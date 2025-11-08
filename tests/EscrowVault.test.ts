// EscrowVault.test.ts
import { describe, it, expect, beforeEach } from "vitest";

const ERR_UNAUTHORIZED = 200;
const ERR_INVALID_LEASE = 201;
const ERR_INSUFFICIENT_FUNDS = 202;
const ERR_TRANSFER_FAILED = 203;
const ERR_LEASE_NOT_COMPLETED = 204;
const ERR_ALREADY_RELEASED = 205;
const ERR_INVALID_AMOUNT = 206;
const ERR_REFUND_EXCEEDS_PAID = 207;

interface Result<T> {
  isOk: boolean;
  value: T;
}

class EscrowVaultMock {
  state: {
    leasingContract: string;
    escrowBalances: Map<bigint, bigint>;
    releasedToProvider: Map<bigint, boolean>;
    refundedToUser: Map<bigint, boolean>;
  } = {
    leasingContract: "ST1LEASING",
    escrowBalances: new Map(),
    releasedToProvider: new Map(),
    refundedToUser: new Map(),
  };
  caller = "ST1LEASING";
  transfers: Array<{ amount: bigint; from: string; to: string }> = [];

  reset() {
    this.state = {
      leasingContract: "ST1LEASING",
      escrowBalances: new Map(),
      releasedToProvider: new Map(),
      refundedToUser: new Map(),
    };
    this.caller = "ST1LEASING";
    this.transfers = [];
  }

  mockTokenTransfer(amount: bigint, to: string): Result<boolean> {
    this.transfers.push({ amount, from: "contract", to });
    return { isOk: true, value: true };
  }

  depositForLease(leaseId: bigint, amount: bigint): Result<bigint> {
    if (this.caller !== this.state.leasingContract)
      return { isOk: false, value: BigInt(ERR_UNAUTHORIZED) };
    if (amount <= 0n) return { isOk: false, value: BigInt(ERR_INVALID_AMOUNT) };
    const current = this.state.escrowBalances.get(leaseId) || 0n;
    this.state.escrowBalances.set(leaseId, current + amount);
    return { isOk: true, value: amount };
  }

  getEscrowBalance(leaseId: bigint): bigint {
    return this.state.escrowBalances.get(leaseId) || 0n;
  }

  releaseToProvider(
    leaseId: bigint,
    amount: bigint,
    provider: string
  ): Result<bigint> {
    if (this.caller !== this.state.leasingContract)
      return { isOk: false, value: BigInt(ERR_UNAUTHORIZED) };
    const alreadyReleased = this.state.releasedToProvider.get(leaseId) || false;
    if (alreadyReleased)
      return { isOk: false, value: BigInt(ERR_ALREADY_RELEASED) };
    const balance = this.getEscrowBalance(leaseId);
    if (balance < amount)
      return { isOk: false, value: BigInt(ERR_INSUFFICIENT_FUNDS) };
    if (amount <= 0n) return { isOk: false, value: BigInt(ERR_INVALID_AMOUNT) };
    this.mockTokenTransfer(amount, provider);
    this.state.escrowBalances.set(leaseId, balance - amount);
    this.state.releasedToProvider.set(leaseId, true);
    return { isOk: true, value: amount };
  }

  releaseFunds(leaseId: bigint, amount: bigint, user: string): Result<bigint> {
    if (this.caller !== this.state.leasingContract)
      return { isOk: false, value: BigInt(ERR_UNAUTHORIZED) };
    const alreadyRefunded = this.state.refundedToUser.get(leaseId) || false;
    if (alreadyRefunded)
      return { isOk: false, value: BigInt(ERR_ALREADY_RELEASED) };
    const balance = this.getEscrowBalance(leaseId);
    if (balance < amount)
      return { isOk: false, value: BigInt(ERR_INSUFFICIENT_FUNDS) };
    if (amount <= 0n) return { isOk: false, value: BigInt(ERR_INVALID_AMOUNT) };
    this.mockTokenTransfer(amount, user);
    this.state.escrowBalances.set(leaseId, balance - amount);
    this.state.refundedToUser.set(leaseId, true);
    return { isOk: true, value: amount };
  }

  emergencyWithdraw(
    leaseId: bigint,
    amount: bigint,
    to: string
  ): Result<bigint> {
    if (this.caller !== this.state.leasingContract)
      return { isOk: false, value: BigInt(ERR_UNAUTHORIZED) };
    const balance = this.getEscrowBalance(leaseId);
    if (balance < amount)
      return { isOk: false, value: BigInt(ERR_INSUFFICIENT_FUNDS) };
    this.mockTokenTransfer(amount, to);
    this.state.escrowBalances.set(leaseId, balance - amount);
    return { isOk: true, value: amount };
  }

  setLeasingContract(newContract: string): Result<boolean> {
    if (this.caller !== this.state.leasingContract)
      return { isOk: false, value: false };
    this.state.leasingContract = newContract;
    return { isOk: true, value: true };
  }
}

describe("EscrowVault", () => {
  let vault: EscrowVaultMock;

  beforeEach(() => {
    vault = new EscrowVaultMock();
    vault.reset();
  });

  it("deposits funds for a lease", () => {
    const result = vault.depositForLease(0n, 500n);
    expect(result.isOk).toBe(true);
    expect(vault.getEscrowBalance(0n)).toBe(500n);
  });

  it("releases funds to provider after completion", () => {
    vault.depositForLease(0n, 1000n);
    const result = vault.releaseToProvider(0n, 1000n, "ST1PROVIDER");
    expect(result.isOk).toBe(true);
    expect(vault.getEscrowBalance(0n)).toBe(0n);
    expect(vault.transfers[0].to).toBe("ST1PROVIDER");
    expect(vault.transfers[0].amount).toBe(1000n);
  });

  it("refunds user on lease termination", () => {
    vault.depositForLease(0n, 300n);
    const result = vault.releaseFunds(0n, 300n, "ST1USER");
    expect(result.isOk).toBe(true);
    expect(vault.getEscrowBalance(0n)).toBe(0n);
    expect(vault.transfers[0].to).toBe("ST1USER");
  });

  it("prevents double release to provider", () => {
    vault.depositForLease(0n, 1000n);
    vault.releaseToProvider(0n, 1000n, "ST1PROVIDER");
    const result = vault.releaseToProvider(0n, 500n, "ST1PROVIDER");
    expect(result.isOk).toBe(false);
    expect(result.value).toBe(BigInt(ERR_ALREADY_RELEASED));
  });

  it("prevents unauthorized deposit", () => {
    vault.caller = "ST3HACKER";
    const result = vault.depositForLease(0n, 100n);
    expect(result.isOk).toBe(false);
    expect(result.value).toBe(BigInt(ERR_UNAUTHORIZED));
  });

  it("supports emergency withdrawal", () => {
    vault.depositForLease(0n, 800n);
    const result = vault.emergencyWithdraw(0n, 800n, "ST1ADMIN");
    expect(result.isOk).toBe(true);
    expect(vault.getEscrowBalance(0n)).toBe(0n);
  });

  it("allows leasing contract update by current contract", () => {
    const result = vault.setLeasingContract("ST2NEWLEASING");
    expect(result.isOk).toBe(true);
    vault.caller = "ST2NEWLEASING";
    const deposit = vault.depositForLease(1n, 200n);
    expect(deposit.isOk).toBe(true);
  });

  it("rejects insufficient funds release", () => {
    vault.depositForLease(0n, 200n);
    const result = vault.releaseToProvider(0n, 500n, "ST1PROVIDER");
    expect(result.isOk).toBe(false);
    expect(result.value).toBe(BigInt(ERR_INSUFFICIENT_FUNDS));
  });

  it("tracks multiple lease escrows independently", () => {
    vault.depositForLease(0n, 1000n);
    vault.depositForLease(1n, 2000n);
    vault.releaseToProvider(0n, 1000n, "ST1PROVIDER");
    expect(vault.getEscrowBalance(0n)).toBe(0n);
    expect(vault.getEscrowBalance(1n)).toBe(2000n);
  });

  it("prevents zero amount operations", () => {
    const result = vault.depositForLease(0n, 0n);
    expect(result.isOk).toBe(false);
    expect(result.value).toBe(BigInt(ERR_INVALID_AMOUNT));
  });
});
