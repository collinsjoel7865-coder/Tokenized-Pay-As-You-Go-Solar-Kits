import { describe, it, expect, beforeEach } from "vitest";
import { Cl } from "@stacks/transactions";

const ERR_UNAUTHORIZED = 100;
const ERR_INVALID_KIT = 101;
const ERR_INVALID_AMOUNT = 102;
const ERR_INVALID_INTERVAL = 103;
const ERR_LEASE_NOT_FOUND = 104;
const ERR_LEASE_INACTIVE = 105;
const ERR_INSUFFICIENT_PAYMENT = 106;
const ERR_OVERPAYMENT = 107;
const ERR_KIT_NOT_OWNED = 108;
const ERR_TRANSFER_FAILED = 109;
const ERR_ACTIVATION_LOCKED = 110;
const ERR_ESCROW_NOT_SET = 112;
const ERR_PROVIDER_MISMATCH = 113;
const ERR_PAYMENT_TOO_EARLY = 114;
const ERR_LEASE_COMPLETED = 115;

interface Lease {
  kitId: bigint;
  user: string;
  provider: string;
  totalAmount: bigint;
  paidAmount: bigint;
  paymentInterval: bigint;
  startBlock: bigint;
  lastPaymentBlock: bigint;
  active: boolean;
  completed: boolean;
  activationLocked: boolean;
}

interface Result<T> {
  isOk: boolean;
  value: T;
}

class LeasingContractMock {
  state: {
    nextLeaseId: bigint;
    escrowContract: string | null;
    activationManager: string | null;
    leases: Map<bigint, Lease>;
    kitLease: Map<bigint, bigint>;
    userLeases: Map<string, bigint[]>;
  } = {
    nextLeaseId: 0n,
    escrowContract: null,
    activationManager: null,
    leases: new Map(),
    kitLease: new Map(),
    userLeases: new Map(),
  };
  blockHeight = 1000n;
  caller = "ST1USER";
  kitOwner = "ST1PROVIDER";
  transfers: Array<{
    token: string;
    amount: bigint;
    from: string;
    to: string;
  }> = [];

  reset() {
    this.state = {
      nextLeaseId: 0n,
      escrowContract: null,
      activationManager: null,
      leases: new Map(),
      kitLease: new Map(),
      userLeases: new Map(),
    };
    this.blockHeight = 1000n;
    this.caller = "ST1USER";
    this.kitOwner = "ST1PROVIDER";
    this.transfers = [];
  }

  mockKitOwner(kitId: bigint): string {
    return this.kitOwner;
  }

  mockKitTransfer(kitId: bigint, to: string): Result<boolean> {
    if (to === this.caller || to === "contract") {
      return { isOk: true, value: true };
    }
    return { isOk: false, value: false };
  }

  mockTokenTransfer(amount: bigint, from: string, to: string): Result<boolean> {
    this.transfers.push({ token: "PaymentToken", amount, from, to });
    return { isOk: true, value: true };
  }

  initializeContracts(escrow: string, activation: string): Result<boolean> {
    if (this.state.escrowContract !== null)
      return { isOk: false, value: false };
    this.state.escrowContract = escrow;
    this.state.activationManager = activation;
    return { isOk: true, value: true };
  }

  startLease(
    kitId: bigint,
    totalAmount: bigint,
    interval: bigint
  ): Result<bigint> {
    if (this.mockKitOwner(kitId) !== this.kitOwner)
      return { isOk: false, value: BigInt(ERR_INVALID_KIT) };
    const transfer = this.mockKitTransfer(kitId, this.caller);
    if (!transfer.isOk)
      return { isOk: false, value: BigInt(ERR_TRANSFER_FAILED) };

    const leaseId = this.state.nextLeaseId;
    const lease: Lease = {
      kitId,
      user: this.caller,
      provider: this.kitOwner,
      totalAmount,
      paidAmount: 0n,
      paymentInterval: interval,
      startBlock: this.blockHeight,
      lastPaymentBlock: this.blockHeight,
      active: true,
      completed: false,
      activationLocked: false,
    };
    this.state.leases.set(leaseId, lease);
    this.state.kitLease.set(kitId, leaseId);
    const userList = this.state.userLeases.get(this.caller) || [];
    userList.push(leaseId);
    this.state.userLeases.set(this.caller, userList.slice(0, 200));
    this.state.nextLeaseId += 1n;
    return { isOk: true, value: leaseId };
  }

  getLease(leaseId: bigint): Lease | null {
    return this.state.leases.get(leaseId) || null;
  }

  makePayment(leaseId: bigint, amount: bigint): Result<bigint> {
    const lease = this.state.leases.get(leaseId);
    if (!lease) return { isOk: false, value: BigInt(ERR_LEASE_NOT_FOUND) };
    if (lease.user !== this.caller)
      return { isOk: false, value: BigInt(ERR_UNAUTHORIZED) };
    if (!lease.active)
      return { isOk: false, value: BigInt(ERR_LEASE_INACTIVE) };
    if (lease.completed)
      return { isOk: false, value: BigInt(ERR_LEASE_COMPLETED) };

    const remaining = lease.totalAmount - lease.paidAmount;
    if (amount <= 0n || amount > remaining)
      return { isOk: false, value: BigInt(ERR_INSUFFICIENT_PAYMENT) };

    const elapsed = this.blockHeight - lease.lastPaymentBlock;
    if (elapsed < lease.paymentInterval)
      return { isOk: false, value: BigInt(ERR_PAYMENT_TOO_EARLY) };

    if (!this.state.escrowContract)
      return { isOk: false, value: BigInt(ERR_ESCROW_NOT_SET) };

    this.mockTokenTransfer(amount, this.caller, this.state.escrowContract);
    const newPaid = lease.paidAmount + amount;
    const isComplete = newPaid >= lease.totalAmount;
    lease.paidAmount = isComplete ? lease.totalAmount : newPaid;
    lease.lastPaymentBlock = this.blockHeight;
    lease.completed = isComplete;
    return { isOk: true, value: amount };
  }

  terminateLease(leaseId: bigint): Result<boolean> {
    const lease = this.state.leases.get(leaseId);
    if (!lease) return { isOk: false, value: false };
    if (lease.user !== this.caller && lease.provider !== this.caller)
      return { isOk: false, value: false };
    if (!lease.active) return { isOk: false, value: false };
    lease.active = false;
    lease.activationLocked = true;
    return { isOk: true, value: true };
  }

  completeLease(leaseId: bigint): Result<boolean> {
    const lease = this.state.leases.get(leaseId);
    if (!lease) return { isOk: false, value: false };
    if (lease.paidAmount < lease.totalAmount)
      return { isOk: false, value: false };
    if (lease.completed) return { isOk: false, value: false };
    lease.completed = true;
    lease.active = false;
    this.mockKitTransfer(lease.kitId, lease.user);
    return { isOk: true, value: true };
  }
}

describe("LeasingContract", () => {
  let contract: LeasingContractMock;

  beforeEach(() => {
    contract = new LeasingContractMock();
    contract.reset();
    contract.initializeContracts("ST2ESCROW", "ST2ACTIVATION");
  });

  it("starts a lease successfully", () => {
    const result = contract.startLease(1n, 1000n, 144n);
    expect(result.isOk).toBe(true);
    expect(result.value).toBe(0n);
    const lease = contract.getLease(0n);
    expect(lease?.kitId).toBe(1n);
    expect(lease?.user).toBe("ST1USER");
    expect(lease?.totalAmount).toBe(1000n);
    expect(lease?.paymentInterval).toBe(144n);
    expect(lease?.active).toBe(true);
  });

  it("makes payment and tracks progress", () => {
    contract.startLease(1n, 1000n, 144n);
    contract.blockHeight += 150n;
    const result = contract.makePayment(0n, 300n);
    expect(result.isOk).toBe(true);
    const lease = contract.getLease(0n);
    expect(lease?.paidAmount).toBe(300n);
    expect(lease?.lastPaymentBlock).toBe(1150n);
    expect(contract.transfers.length).toBe(1);
    expect(contract.transfers[0].amount).toBe(300n);
  });

  it("rejects payment too early", () => {
    contract.startLease(1n, 1000n, 144n);
    contract.blockHeight += 50n;
    const result = contract.makePayment(0n, 300n);
    expect(result.isOk).toBe(false);
    expect(result.value).toBe(BigInt(ERR_PAYMENT_TOO_EARLY));
  });

  it("rejects overpayment", () => {
    contract.startLease(1n, 1000n, 144n);
    contract.blockHeight += 150n;
    const result = contract.makePayment(0n, 1200n);
    expect(result.isOk).toBe(false);
    expect(result.value).toBe(BigInt(ERR_INSUFFICIENT_PAYMENT));
  });

  it("terminates lease by user or provider", () => {
    contract.startLease(1n, 1000n, 144n);
    const result = contract.terminateLease(0n);
    expect(result.isOk).toBe(true);
    const lease = contract.getLease(0n);
    expect(lease?.active).toBe(false);
    expect(lease?.activationLocked).toBe(true);
  });

  it("rejects unauthorized actions", () => {
    contract.startLease(1n, 1000n, 144n);
    contract.caller = "ST3HACKER";
    const result = contract.makePayment(0n, 100n);
    expect(result.isOk).toBe(false);
    expect(result.value).toBe(BigInt(ERR_UNAUTHORIZED));
  });

  it("tracks multiple user leases", () => {
    contract.startLease(1n, 1000n, 100n);
    contract.startLease(2n, 2000n, 200n);
    const leases = contract.state.userLeases.get("ST1USER");
    expect(leases).toEqual([0n, 1n]);
  });
});
