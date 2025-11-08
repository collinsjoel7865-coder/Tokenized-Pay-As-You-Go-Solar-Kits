// ActivationManager.test.ts
import { describe, it, expect, beforeEach } from "vitest";

const ERR_UNAUTHORIZED = 300;
const ERR_KIT_NOT_FOUND = 301;
const ERR_ALREADY_ACTIVE = 302;
const ERR_ALREADY_LOCKED = 303;
const ERR_LEASE_MISMATCH = 305;
const ERR_ORACLE_NOT_SET = 306;

interface KitStatus {
  active: boolean;
  lastUpdated: bigint;
  leaseId: bigint | null;
  lockedBy: string | null;
}

interface Result<T> {
  isOk: boolean;
  value: T;
}

class ActivationManagerMock {
  state: {
    leasingContract: string;
    oracleContract: string | null;
    kitStatus: Map<bigint, KitStatus>;
    leaseKit: Map<bigint, bigint>;
  } = {
    leasingContract: "ST1LEASING",
    oracleContract: null,
    kitStatus: new Map(),
    leaseKit: new Map(),
  };
  caller = "ST1LEASING";
  blockHeight = 1000n;

  reset() {
    this.state = {
      leasingContract: "ST1LEASING",
      oracleContract: null,
      kitStatus: new Map(),
      leaseKit: new Map(),
    };
    this.caller = "ST1LEASING";
    this.blockHeight = 1000n;
  }

  isLeasingContract(): boolean {
    return this.caller === this.state.leasingContract;
  }

  isOracle(): boolean {
    return this.state.oracleContract === this.caller;
  }

  initializeOracle(oracle: string): Result<boolean> {
    if (!this.isLeasingContract()) return { isOk: false, value: false };
    if (this.state.oracleContract !== null)
      return { isOk: false, value: false };
    this.state.oracleContract = oracle;
    return { isOk: true, value: true };
  }

  registerKit(kitId: bigint, leaseId: bigint): Result<boolean> {
    if (!this.isLeasingContract())
      return { isOk: false, value: BigInt(ERR_UNAUTHORIZED) };
    if (this.state.kitStatus.has(kitId))
      return { isOk: false, value: BigInt(ERR_ALREADY_ACTIVE) };
    this.state.kitStatus.set(kitId, {
      active: true,
      lastUpdated: this.blockHeight,
      leaseId,
      lockedBy: null,
    });
    this.state.leaseKit.set(leaseId, kitId);
    return { isOk: true, value: true };
  }

  getKitStatus(kitId: bigint): KitStatus | null {
    return this.state.kitStatus.get(kitId) || null;
  }

  isKitActive(kitId: bigint): boolean {
    const status = this.getKitStatus(kitId);
    return status?.active ?? false;
  }

  lockKit(kitId: bigint): Result<boolean> {
    if (!this.isLeasingContract() && !this.isOracle())
      return { isOk: false, value: BigInt(ERR_UNAUTHORIZED) };
    const status = this.state.kitStatus.get(kitId);
    if (!status) return { isOk: false, value: BigInt(ERR_KIT_NOT_FOUND) };
    if (!status.active)
      return { isOk: false, value: BigInt(ERR_ALREADY_LOCKED) };
    this.state.kitStatus.set(kitId, {
      ...status,
      active: false,
      lastUpdated: this.blockHeight,
      lockedBy: this.caller,
    });
    return { isOk: true, value: true };
  }

  unlockKit(kitId: bigint): Result<boolean> {
    if (!this.isLeasingContract() && !this.isOracle())
      return { isOk: false, value: BigInt(ERR_UNAUTHORIZED) };
    const status = this.state.kitStatus.get(kitId);
    if (!status) return { isOk: false, value: BigInt(ERR_KIT_NOT_FOUND) };
    if (status.active)
      return { isOk: false, value: BigInt(ERR_ALREADY_ACTIVE) };
    this.state.kitStatus.set(kitId, {
      ...status,
      active: true,
      lastUpdated: this.blockHeight,
      lockedBy: null,
    });
    return { isOk: true, value: true };
  }

  forceStatus(kitId: bigint, active: boolean): Result<boolean> {
    if (!this.isOracle())
      return { isOk: false, value: BigInt(ERR_UNAUTHORIZED) };
    const status = this.state.kitStatus.get(kitId);
    if (!status) return { isOk: false, value: BigInt(ERR_KIT_NOT_FOUND) };
    this.state.kitStatus.set(kitId, {
      ...status,
      active,
      lastUpdated: this.blockHeight,
      lockedBy: active ? null : this.caller,
    });
    return { isOk: true, value: true };
  }

  reportFault(kitId: bigint): Result<boolean> {
    if (!this.isOracle())
      return { isOk: false, value: BigInt(ERR_UNAUTHORIZED) };
    return this.lockKit(kitId);
  }
}

describe("ActivationManager", () => {
  let manager: ActivationManagerMock;

  beforeEach(() => {
    manager = new ActivationManagerMock();
    manager.reset();
    manager.initializeOracle("ST2ORACLE");
  });

  it("registers and activates a kit", () => {
    const result = manager.registerKit(1n, 100n);
    expect(result.isOk).toBe(true);
    const status = manager.getKitStatus(1n);
    expect(status?.active).toBe(true);
    expect(status?.leaseId).toBe(100n);
  });

  it("locks kit via leasing contract", () => {
    manager.registerKit(1n, 100n);
    const result = manager.lockKit(1n);
    expect(result.isOk).toBe(true);
    expect(manager.isKitActive(1n)).toBe(false);
    expect(manager.getKitStatus(1n)?.lockedBy).toBe("ST1LEASING");
  });

  it("unlocks kit after payment", () => {
    manager.registerKit(1n, 100n);
    manager.lockKit(1n);
    const result = manager.unlockKit(1n);
    expect(result.isOk).toBe(true);
    expect(manager.isKitActive(1n)).toBe(true);
  });

  it("allows oracle to force status", () => {
    manager.registerKit(1n, 100n);
    manager.caller = "ST2ORACLE";
    const result = manager.forceStatus(1n, false);
    expect(result.isOk).toBe(true);
    expect(manager.isKitActive(1n)).toBe(false);
  });

  it("prevents double lock", () => {
    manager.registerKit(1n, 100n);
    manager.lockKit(1n);
    const result = manager.lockKit(1n);
    expect(result.isOk).toBe(false);
    expect(result.value).toBe(BigInt(ERR_ALREADY_LOCKED));
  });

  it("prevents unauthorized lock", () => {
    manager.registerKit(1n, 100n);
    manager.caller = "ST3HACKER";
    const result = manager.lockKit(1n);
    expect(result.isOk).toBe(false);
    expect(result.value).toBe(BigInt(ERR_UNAUTHORIZED));
  });

  it("maps lease to kit correctly", () => {
    manager.registerKit(1n, 100n);
    manager.registerKit(2n, 101n);
    expect(manager.state.leaseKit.get(100n)).toBe(1n);
    expect(manager.state.leaseKit.get(101n)).toBe(2n);
  });

  it("oracle reports fault and locks kit", () => {
    manager.registerKit(1n, 100n);
    manager.caller = "ST2ORACLE";
    const result = manager.reportFault(1n);
    expect(result.isOk).toBe(true);
    expect(manager.isKitActive(1n)).toBe(false);
  });

  it("rejects kit registration if already active", () => {
    manager.registerKit(1n, 100n);
    const result = manager.registerKit(1n, 101n);
    expect(result.isOk).toBe(false);
    expect(result.value).toBe(BigInt(ERR_ALREADY_ACTIVE));
  });

  it("updates leasing contract by current owner", () => {
    manager.caller = "ST1LEASING";
    manager.registerKit(1n, 100n);
    manager.caller = "ST1LEASING";
    manager.state.leasingContract = "ST2NEWLEASING";
    manager.caller = "ST2NEWLEASING";
    const result = manager.lockKit(1n);
    expect(result.isOk).toBe(true);
  });
});
