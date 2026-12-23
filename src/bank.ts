// The connection to Enable Banking. Read-only: anything not on the list below is refused before it leaves this computer.
// Based on BankMCP (MIT, copyright (c) 2026 Nils Smed).
import type { Chip, ChipKeys } from "./chip.ts";
import { CliError, EXIT } from "./errors.ts";

const API = "https://api.enablebanking.com";
const UUID = "[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}";
export const isUuid = (s: unknown): s is string => typeof s === "string" && new RegExp(`^${UUID}$`).test(s);

const ALLOWED = [
  /^GET \/application$/,
  /^GET \/aspsps$/,
  /^POST \/auth$/,
  /^POST \/sessions$/,
  new RegExp(`^(GET|DELETE) /sessions/${UUID}$`),
  new RegExp(`^GET /accounts/${UUID}/(balances|transactions)$`),
];

export interface Amount {
  currency: string;
  amount: string;
}
interface AccountNumber {
  iban?: string;
  other?: { identification?: string };
}
export interface BankInfo {
  name: string;
  country: string;
  psu_types?: string[];
  maximum_consent_validity?: number;
}
export interface BankAccount {
  uid?: string;
  account_id?: AccountNumber;
  name?: string;
  product?: string;
  currency: string;
  cash_account_type?: string;
  identification_hash: string;
}
export interface Balance {
  name?: string;
  balance_amount: Amount;
  balance_type: string;
  reference_date?: string;
}
export interface Transaction {
  entry_reference?: string;
  transaction_amount: Amount;
  credit_debit_indicator: "CRDT" | "DBIT";
  status: string;
  booking_date?: string;
  value_date?: string;
  transaction_date?: string;
  creditor?: { name?: string };
  debtor?: { name?: string };
  creditor_account?: AccountNumber;
  debtor_account?: AccountNumber;
  remittance_information?: string[];
  bank_transaction_code?: { description?: string };
  merchant_category_code?: string;
  balance_after_transaction?: Amount;
  note?: string;
}
export interface BankSession {
  session_id: string;
  accounts: BankAccount[];
  access: { valid_until: string };
}
export interface Application {
  redirect_urls: string[];
  active: boolean;
}

/** An error reported by Enable Banking. Holds only our own wording, never the text that was received. */
export class BankError extends CliError {
  status = 0;
}

const SESSION_OVER = ["EXPIRED_SESSION", "CLOSED_SESSION", "REVOKED_SESSION", "SESSION_DOES_NOT_EXIST"];

export const accessExpired = () => new BankError("access_expired", EXIT.needsUser, "Access to this bank has ended.", "Ask the user to run: bank-cli-for-agents connect <bank> --country <country>");

export const unreadable = () => new BankError("bank_failed", EXIT.bank, "Enable Banking sent an answer that could not be read.", "Try again later.");

function explain(status: number, body: string): BankError {
  let code = "";
  try {
    const { error } = JSON.parse(body) as { error?: unknown };
    if (typeof error === "string" && /^[A-Z_]{3,60}$/.test(error)) code = error;
  } catch {
    // No code to go by.
  }
  if (status === 429 || code === "ASPSP_RATE_LIMIT_EXCEEDED")
    return new BankError(
      "too_many_requests",
      EXIT.bank,
      "The bank refused because there were too many requests. Access is still valid.",
      "Do not try again now. Banks allow only a few reads a day; try again tomorrow and use the saved data until then.",
    );
  if (SESSION_OVER.includes(code)) return accessExpired();
  if (status === 403 && /not active/i.test(body))
    return new BankError("application_not_active", EXIT.needsUser, "The Enable Banking application is not active yet.", "Ask the user to open the Enable Banking control panel and activate it by linking their accounts.");
  switch (code) {
    case "NO_ACCOUNTS_ADDED":
      return new BankError("accounts_not_linked", EXIT.needsUser, "None of these accounts are linked in the Enable Banking control panel.", "Ask the user to link their accounts there, then connect again.");
    case "REDIRECT_URI_NOT_ALLOWED":
      return new BankError("redirect_not_registered", EXIT.needsUser, "The Enable Banking application does not list the right redirect address.", "Ask the user to run setup, which shows the address to add.");
    case "WRONG_TRANSACTIONS_PERIOD":
      return new BankError("period_not_available", EXIT.usage, "The bank does not provide transactions going back that far.", "Use a later --since date.");
    case "WRONG_AUTHORIZATION_CODE":
    case "EXPIRED_AUTHORIZATION_CODE":
      return new BankError("login_not_accepted", EXIT.needsUser, "The bank login was not accepted or took too long.", "Ask the user to run connect again.");
    case "ASPSP_PSU_ACTION_REQUIRED":
      return new BankError("bank_needs_user", EXIT.needsUser, "The bank wants the user to do something first.", "Ask the user to log in to their bank and check for messages.");
  }
  if (status === 401 || (status === 403 && /application does not exist/i.test(body)))
    return new BankError(
      "application_rejected",
      EXIT.needsUser,
      "Enable Banking did not accept this computer's application.",
      "Ask the user to check in the Enable Banking control panel that the application exists and has this computer's key, and that this computer's clock is right. Then run setup again, with --start-over if the application was deleted.",
    );
  return new BankError("bank_failed", EXIT.bank, `The request failed at Enable Banking or the bank (${status}${code && ` ${code}`}).`, "Try again later.");
}

export class Bank {
  #chip: Chip;
  #keys: ChipKeys;
  #appId: string;
  #fetch: typeof fetch;
  #now: () => number;
  #token?: { value: string; expires: number };

  constructor(chip: Chip, keys: ChipKeys, appId: string, fetcher: typeof fetch, now: () => number) {
    this.#chip = chip;
    this.#keys = keys;
    this.#appId = appId;
    this.#fetch = fetcher;
    this.#now = now;
  }

  async #accessToken(): Promise<string> {
    const now = Math.floor(this.#now() / 1000);
    if (this.#token && this.#token.expires - now > 60) return this.#token.value;
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const expires = now + 300;
    const text = `${part({ typ: "JWT", alg: "RS256", kid: this.#appId })}.${part({ iss: "enablebanking.com", aud: "api.enablebanking.com", iat: now, exp: expires })}`;
    const signature = await this.#chip.sign(this.#keys, Buffer.from(text));
    this.#token = { value: `${text}.${signature.toString("base64url")}`, expires };
    return this.#token.value;
  }

  async request<T>(method: string, path: string, options: { query?: Record<string, string | undefined>; body?: object } = {}): Promise<T> {
    if (!ALLOWED.some((rule) => rule.test(`${method} ${path}`))) throw new CliError("request_blocked", EXIT.internal, "This request is not on the list of allowed requests.", "Report this as a bug.");
    if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0")
      throw new CliError("unsafe_connection", EXIT.needsUser, "Checking of secure connections is switched off on this computer.", "Ask the user to remove the NODE_TLS_REJECT_UNAUTHORIZED setting.");
    const url = new URL(path, API);
    for (const [name, value] of Object.entries(options.query ?? {})) if (value) url.searchParams.set(name, value);
    const headers: Record<string, string> = { Authorization: `Bearer ${await this.#accessToken()}`, Accept: "application/json" };
    if (options.body) headers["Content-Type"] = "application/json";
    let status: number;
    let text: string;
    try {
      const res = await this.#fetch(url, { method, headers, body: options.body && JSON.stringify(options.body), redirect: "error", signal: AbortSignal.timeout(90_000) });
      status = res.status;
      text = await res.text();
    } catch {
      throw new BankError("not_reachable", EXIT.bank, "Enable Banking could not be reached or did not answer in time.", "Check the internet connection and try again later.");
    }
    if (status < 200 || status > 299) {
      const err = explain(status, text);
      err.status = status;
      throw err;
    }
    try {
      return (text ? JSON.parse(text) : {}) as T;
    } catch {
      throw unreadable();
    }
  }

  application() {
    return this.request<Application>("GET", "/application");
  }
  async banks(country: string) {
    return (await this.request<{ aspsps: BankInfo[] }>("GET", "/aspsps", { query: { country } })).aspsps;
  }
  startLogin(body: object) {
    return this.request<{ url: string }>("POST", "/auth", { body });
  }
  finishLogin(code: string) {
    return this.request<BankSession>("POST", "/sessions", { body: { code } });
  }
  async balances(uid: string) {
    return (await this.request<{ balances: Balance[] }>("GET", `/accounts/${uid}/balances`)).balances;
  }

  /** Ends access. Fine if it had already ended. */
  async endSession(id: string): Promise<void> {
    try {
      await this.request("DELETE", `/sessions/${id}`);
    } catch (err) {
      if (!(err instanceof BankError) || (err.code !== "access_expired" && err.status !== 404)) throw err;
    }
  }

  /** All pages, or an error. Never a part of the list. */
  async transactions(uid: string, since: string): Promise<Transaction[]> {
    const list: Transaction[] = [];
    const seen = new Set<string>();
    let next: string | undefined;
    do {
      const page = await this.request<{ transactions: Transaction[]; continuation_key?: string | null }>("GET", `/accounts/${uid}/transactions`, { query: { date_from: since, continuation_key: next } });
      if (!Array.isArray(page.transactions)) throw unreadable();
      for (const t of page.transactions) list.push(t);
      next = page.continuation_key || undefined;
      if (next && (seen.has(next) || seen.size >= 1000))
        throw new BankError("bank_failed", EXIT.bank, "The bank kept sending the same page, so the list is incomplete and was not saved.", "Try again later or use a later --since date.");
      if (next) seen.add(next);
    } while (next);
    return list;
  }

  /** Many refusals do not say whether access has ended. Asks, so nobody has to log in to their bank for nothing. */
  async clarify(err: unknown, sessionId: string): Promise<unknown> {
    if (!(err instanceof BankError) || err.code !== "bank_failed" || err.status < 400 || err.status > 499) return err;
    try {
      const { status } = await this.request<{ status: string }>("GET", `/sessions/${sessionId}`);
      return status === "AUTHORIZED" ? err : accessExpired();
    } catch (second) {
      return second instanceof BankError && (second.code === "access_expired" || second.status === 404) ? accessExpired() : err;
    }
  }
}
