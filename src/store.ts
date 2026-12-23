// Everything that is saved: one encrypted file, plus a small file with the parts that only this computer's chip can use.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import type { Chip, ChipKeys } from "./chip.ts";
import type { StoredTransaction } from "./data.ts";
import { CliError, EXIT } from "./errors.ts";

export interface Session {
  id: string;
  bank: string;
  country: string;
  valid_until: string;
}

export interface Account {
  /** Our own stable name for the account. The same account keeps it when access is renewed. */
  id: string;
  /** Enable Banking's name for the account. Changes with every session. */
  uid: string;
  session_id: string;
  bank: string;
  country: string;
  name?: string;
  product?: string;
  type?: string;
  currency: string;
  number?: string;
  last_fetched?: string;
  transactions: StoredTransaction[];
}

export interface State {
  app_id?: string;
  sessions: Session[];
  accounts: Account[];
}

interface KeyFile {
  version: 1;
  keys: ChipKeys;
  lockedDataKey: string;
}

export function defaultDataDir(): string {
  return process.platform === "darwin"
    ? join(homedir(), "Library", "Application Support", "bank-cli-for-agents")
    : join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "bank-cli-for-agents");
}

const MAGIC = Buffer.from("BCFA1");

export function encrypt(key: Buffer, text: string): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(MAGIC);
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]);
}

export function decrypt(key: Buffer, file: Buffer): string {
  if (file.length < 33 || !file.subarray(0, 5).equals(MAGIC)) throw new Error("not a data file");
  const decipher = createDecipheriv("aes-256-gcm", key, file.subarray(5, 17), { authTagLength: 16 }).setAAD(MAGIC).setAuthTag(file.subarray(17, 33));
  return Buffer.concat([decipher.update(file.subarray(33)), decipher.final()]).toString("utf8");
}

/** Writes to a temporary file first, so an interruption cannot damage what is there. */
function replaceFile(path: string, content: Buffer | string): void {
  const temp = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(temp, content, { mode: 0o600, flush: true });
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

export class Store {
  state: State;
  keys: ChipKeys;
  #dir: string;
  #dataKey: Buffer;

  constructor(dir: string, keys: ChipKeys, dataKey: Buffer, state: State) {
    this.#dir = dir;
    this.keys = keys;
    this.#dataKey = dataKey;
    this.state = state;
  }

  save(): void {
    replaceFile(join(this.#dir, "data.enc"), encrypt(this.#dataKey, JSON.stringify(this.state)));
  }

  static exists(dir: string): boolean {
    return existsSync(join(dir, "key.json"));
  }

  static async create(dir: string, chip: Chip): Promise<Store> {
    const keys = await chip.create();
    const dataKey = randomBytes(32);
    const file: KeyFile = { version: 1, keys, lockedDataKey: await chip.lock(keys, dataKey) };
    const store = new Store(dir, keys, dataKey, { sessions: [], accounts: [] });
    store.save();
    replaceFile(join(dir, "key.json"), JSON.stringify(file));
    return store;
  }

  static async open(dir: string, chip: Chip): Promise<Store> {
    if (!Store.exists(dir)) throw new CliError("setup_needed", EXIT.needsUser, "This computer has not been set up yet.", "Ask the user to run: bank-cli-for-agents setup");
    let file: KeyFile;
    try {
      file = JSON.parse(readFileSync(join(dir, "key.json"), "utf8")) as KeyFile;
      if (file.version !== 1 || typeof file.lockedDataKey !== "string" || typeof file.keys?.publicKey !== "string") throw new Error();
    } catch {
      throw damaged();
    }
    const dataKey = await chip.unlock(file.keys, file.lockedDataKey);
    try {
      const state = JSON.parse(decrypt(dataKey, readFileSync(join(dir, "data.enc")))) as State;
      return new Store(dir, file.keys, dataKey, state);
    } catch {
      throw damaged();
    }
  }

  static async erase(dir: string, chip: Chip): Promise<void> {
    await chip.remove();
    for (const name of ["data.enc", "key.json"]) rmSync(join(dir, name), { force: true });
  }
}

const damaged = () =>
  new CliError("saved_data_damaged", EXIT.needsUser, "The saved data on this computer is damaged and cannot be read.", "Ask the user to run: bank-cli-for-agents setup --start-over");

/** Lets only one command change the saved data at a time. */
export async function whileLocked<T>(dir: string, work: () => Promise<T>, waitMs = 0): Promise<T> {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, "lock");
  const giveUp = Date.now() + waitMs;
  for (;;) {
    try {
      writeFileSync(path, String(process.pid), { flag: "wx", mode: 0o600 });
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
    if (!stillRunning(path)) rmSync(path, { force: true });
    else if (Date.now() < giveUp) await setTimeout(500);
    else throw new CliError("busy", EXIT.internal, "Another command is changing the saved data.", "Wait for it to finish, then try again.");
  }
  try {
    return await work();
  } finally {
    rmSync(path, { force: true });
  }
}

function stillRunning(path: string): boolean {
  try {
    // Process numbers get reused, so a very old lock no longer counts.
    if (Date.now() - statSync(path).mtimeMs > 3_600_000) return false;
    const pid = Number(readFileSync(path, "utf8"));
    if (!Number.isInteger(pid) || pid <= 0) return false;
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}
