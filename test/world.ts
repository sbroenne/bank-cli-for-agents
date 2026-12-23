// A made-up bank and a stand-in for the security chip. Test code only: neither is part of the published package.
import { constants, generateKeyPairSync, privateDecrypt, publicEncrypt, sign, verify } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run, REDIRECT } from "../src/app.ts";
import type { Balance, BankAccount, Transaction } from "../src/bank.ts";
import type { Chip } from "../src/chip.ts";

export const APP_ID = "11111111-2222-4333-8444-555555555555";
export const NOW = Date.parse("2026-06-15T12:00:00Z");
export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export function fakeChip(): Chip & { publicKey(): string } {
  let pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const oaep = { padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" };
  const publicKey = () => pair.publicKey.export({ type: "spki", format: "pem" }) as string;
  return {
    publicKey,
    create: async () => {
      pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
      return { publicKey: publicKey() };
    },
    sign: async (_keys, message) => sign("sha256", message, pair.privateKey),
    lock: async (_keys, secret) => publicEncrypt({ key: pair.publicKey, ...oaep }, secret).toString("base64"),
    unlock: async (_keys, locked) => privateDecrypt({ key: pair.privateKey, ...oaep }, Buffer.from(locked, "base64")),
    remove: async () => {},
  };
}

export interface FakeAccount extends BankAccount {
  balances: Balance[];
  transactions: Transaction[];
}

export const booking = (date: string, amount: number, more: Partial<Transaction> = {}): Transaction => ({
  transaction_amount: { currency: "EUR", amount: String(Math.abs(amount)) },
  credit_debit_indicator: amount < 0 ? "DBIT" : "CRDT",
  status: "BOOK",
  booking_date: date,
  ...more,
});

export const account = (n: number, iban: string, more: Partial<FakeAccount> = {}): FakeAccount => ({
  uid: uuid(n),
  account_id: { iban },
  name: `Account ${n}`,
  currency: "EUR",
  cash_account_type: "CACC",
  identification_hash: `fingerprint-${iban}`,
  balances: [{ balance_type: "CLBD", balance_amount: { currency: "EUR", amount: "100.50" }, reference_date: "2026-06-14" }],
  transactions: [],
  ...more,
});

export class World {
  dataDir = mkdtempSync(join(tmpdir(), "bank-cli-test-"));
  chip = fakeChip();
  now = NOW;
  interactive = true;
  command = "bank-cli-for-agents";
  answers: Array<string | ((opened: string) => string)> = [];
  opened = "";
  requests: string[] = [];
  bodies: unknown[] = [];
  tokens = new Set<string>();
  pageSize = 100;
  sessionsEnded: string[] = [];
  /** Accounts each new bank login gives access to. */
  logins: FakeAccount[][] = [];
  accounts = new Map<string, FakeAccount>();
  /** Makes requests fail: the first matching part of "METHOD path" wins. */
  failures: Array<{ match: string; status: number; body: string }> = [];
  #sessions = 100;

  async run(...argv: string[]) {
    let out = "";
    let err = "";
    const code = await run(argv, {
      dataDir: this.dataDir,
      chip: () => this.chip,
      fetch: this.#fetch as typeof fetch,
      out: (text) => (out += text),
      err: (text) => (err += text),
      interactive: this.interactive,
      ask: async () => {
        const answer = this.answers.shift();
        if (answer === undefined) throw new Error("asked more often than expected");
        return typeof answer === "string" ? answer : answer(this.opened);
      },
      openBrowser: (url) => (this.opened = url),
      now: () => this.now,
      command: this.command,
    });
    return { code, out, err, json: () => JSON.parse(out), error: () => JSON.parse(err).error as { code: string; message: string; next_step: string } };
  }

  async setup() {
    this.answers = [APP_ID];
    return this.run("setup");
  }

  static paste(opened: string): string {
    return `${REDIRECT}?state=${new URL(opened).searchParams.get("state")}&code=one-time-login-code`;
  }

  async connect(accounts: FakeAccount[], bank = "Example Bank", ...more: string[]) {
    this.logins.push(accounts);
    this.answers = [World.paste];
    return this.run("connect", bank, "--country", "DE", ...more);
  }

  /** Set up, one bank connected, and from then on nobody at the terminal. */
  static async connected(...accounts: FakeAccount[]) {
    const world = new World();
    await world.setup();
    const { code, err } = await world.connect(accounts);
    if (code !== 0) throw new Error(err);
    world.interactive = false;
    world.requests = [];
    return world;
  }

  [Symbol.dispose]() {
    rmSync(this.dataDir, { recursive: true, force: true });
  }

  #fetch = async (input: URL, init: RequestInit): Promise<Response> => {
    const request = `${init.method} ${input.pathname}${input.search}`;
    this.requests.push(request);
    if (input.origin !== "https://api.enablebanking.com") throw new Error("wrong server");
    const token = (init.headers as Record<string, string>).Authorization.replace("Bearer ", "");
    this.tokens.add(token);
    const [head, body, signature] = token.split(".");
    if (!verify("sha256", Buffer.from(`${head}.${body}`), this.chip.publicKey(), Buffer.from(signature, "base64url"))) return new Response("{}", { status: 401 });
    if (init.body) this.bodies.push(JSON.parse(init.body as string));

    const failure = this.failures.find((f) => request.includes(f.match));
    if (failure) return new Response(failure.body, { status: failure.status });

    const reply = (value: object) => Response.json(value);
    const uid = input.pathname.split("/")[2];
    if (input.pathname === "/application") return reply({ active: true, redirect_urls: [REDIRECT] });
    if (input.pathname === "/aspsps")
      return reply({
        aspsps: ["Example Bank", "Other Bank", "Other Bank Business"].map((name) => ({ name, country: "DE", psu_types: ["personal"], maximum_consent_validity: 180 * 86_400 })),
      });
    if (input.pathname === "/auth") return reply({ url: `https://login.example/start?state=${(this.bodies.at(-1) as { state: string }).state}` });
    if (request === "POST /sessions") {
      const accounts = this.logins.shift()!;
      for (const a of accounts) if (a.uid) this.accounts.set(a.uid, a);
      return reply({ session_id: uuid(this.#sessions++), accounts, access: { valid_until: new Date(this.now + 90 * 86_400_000).toISOString() } });
    }
    if (request.startsWith("DELETE /sessions/")) {
      this.sessionsEnded.push(uid);
      return reply({});
    }
    if (request.startsWith("GET /sessions/")) return reply({ status: "AUTHORIZED" });
    if (input.pathname.endsWith("/balances")) return reply({ balances: this.accounts.get(uid)!.balances });
    const from = input.searchParams.get("date_from")!;
    const start = Number(input.searchParams.get("continuation_key") ?? 0);
    const list = this.accounts.get(uid)!.transactions.filter((t) => (t.booking_date ?? "9999") >= from);
    const end = start + this.pageSize;
    return reply({ transactions: list.slice(start, end), continuation_key: end < list.length ? String(end) : null });
  };
}
