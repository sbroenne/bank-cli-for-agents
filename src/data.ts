// Turns what banks send into clear, consistent data. Parts are based on BankMCP (MIT, copyright (c) 2026 Nils Smed).
import { createHash } from "node:crypto";
import type { Balance, Transaction } from "./bank.ts";
import type { Account } from "./store.ts";

export interface StoredTransaction {
  id: string;
  date: string;
  value_date?: string;
  /** Negative means money out. */
  amount: number;
  currency: string;
  counterparty?: string;
  counterparty_account?: string;
  description?: string;
  status: "booked" | "pending" | "scheduled" | "other";
  balance_after?: number;
  merchant_category_code?: string;
}

export const DAY = 86_400_000;
export const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (date: string, days: number) => isoDate(Date.parse(date) + days * DAY);
export const daysLeft = (until: string, now: number) => Math.max(0, Math.floor((Date.parse(until) - now) / DAY)) || 0;
export const hash = (...parts: unknown[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 16);

/** Removes invisible and direction-changing characters, which could hide text from people but not from an AI. */
export function clean(text: string | undefined | null): string | undefined {
  if (typeof text !== "string") return undefined;
  const result = text
    .normalize("NFKC")
    .replace(/\s+/gu, " ")
    .replace(/[\p{C}\u115F\u1160\u3164\u034F\u{FE00}-\u{FE0F}\u{E0100}-\u{E01EF}]/gu, "")
    .trim();
  return result || undefined;
}

function toNumber(amount: string): number {
  const n = Number(amount);
  if (!amount || !Number.isFinite(n)) throw new TypeError("not an amount");
  return n;
}

// --- Hiding account numbers ---

const compact = (s: string) => s.replace(/[^0-9a-z]/gi, "").toUpperCase();

export function maskNumber(number: string | undefined): string | undefined {
  if (!number) return undefined;
  const plain = compact(number);
  return plain.length >= 8 ? `****${plain.slice(-4)}` : "****";
}

const NUMBERS = [
  // International account numbers, in one piece or in groups of four.
  /(?<![A-Z0-9])[A-Z]{2}\d{2}[A-Z0-9]{11,30}(?![A-Z0-9])/gi,
  /(?<![A-Z0-9])[A-Z]{2}\d{2}(?:[ -]?[A-Z]{4})?(?:[ -]?(?=[A-Z]{0,3}\d)[A-Z0-9]{4}){2,7}(?:[ -]?\d{1,3}(?!\d))?/gi,
  // Card numbers in groups.
  /\d{4}(?:[ -]\d{4}){2,}(?:[ -]\d{1,4}(?!\d))?/g,
  /\d{4}[ -]\d{6}[ -]\d{5}/g,
  /\d{7,}/g,
];

/** Hides the given account numbers and anything else that looks like one. */
export function hideNumbers(text: string | undefined, known: string[] = []): string | undefined {
  if (!text) return text;
  for (const number of known) {
    const plain = compact(number);
    if (plain.length >= 5) text = text.replace(new RegExp([...plain].join("[ ./-]?"), "gi"), "[number hidden]");
  }
  for (const pattern of NUMBERS) text = text.replace(pattern, "[number hidden]");
  return text;
}

// --- Balances ---

const BOOKED = ["CLBD", "ITBD", "PRCD", "OPBD"];
const AVAILABLE = ["CLAV", "ITAV", "FWAV", "OPAV"];

export function readBalances(balances: Balance[]) {
  const newest = (list: Balance[]) => list.toSorted((a, b) => (b.reference_date ?? "").localeCompare(a.reference_date ?? ""))[0];
  const firstOf = (types: string[], list: Balance[]) => types.map((type) => newest(list.filter((b) => b.balance_type === type))).find((b) => b);
  const booked = firstOf(BOOKED, balances);
  const rest = balances.filter((b) => !BOOKED.includes(b.balance_type));
  const available = firstOf(AVAILABLE, rest) ?? newest(rest.filter((b) => /avail/i.test(b.name ?? "")));
  const value = (b: Balance | undefined) => (b ? toNumber(b.balance_amount.amount) : null);
  return {
    balance: value(booked),
    balance_date: booked?.reference_date ?? null,
    available: value(available),
    other_balances: rest.filter((b) => b !== available).map((b) => ({ type: b.balance_type, amount: value(b), currency: b.balance_amount.currency })),
    warning: booked ? null : "The bank did not report the real balance. Available money can include an overdraft or credit limit, so do not count it as the balance.",
  };
}

// --- Transactions ---

const STATUS: Record<string, StoredTransaction["status"]> = { BOOK: "booked", PDNG: "pending", HOLD: "pending", SCHD: "scheduled" };

export function readTransactions(accountId: string, list: Transaction[]): StoredTransaction[] {
  const counts = new Map<string, number>();
  const result = new Map<string, StoredTransaction>();
  for (const t of list) {
    if (t.status === "CNCL" || t.status === "RJCT") continue;
    const out = t.credit_debit_indicator === "DBIT";
    const amount = toNumber(t.transaction_amount.amount);
    // Some banks already send money out as a negative amount.
    const signed = out ? -Math.abs(amount) : amount;
    const counterparty = clean(out ? t.creditor?.name : t.debtor?.name);
    const other = out ? t.creditor_account : t.debtor_account;
    const description = [t.remittance_information?.join(" "), t.bank_transaction_code?.description, t.note].map(clean).find((s) => s);
    let id: string;
    if (t.entry_reference) {
      id = hash(accountId, t.entry_reference);
    } else {
      // Two identical purchases on one day must both stay, so equal ones are numbered.
      const same = hash(accountId, t.booking_date, t.value_date, t.transaction_date, signed, t.transaction_amount.currency, counterparty, description, t.balance_after_transaction?.amount);
      const n = (counts.get(same) ?? 0) + 1;
      counts.set(same, n);
      id = n === 1 ? same : hash(same, n);
    }
    result.set(id, {
      id,
      date: t.booking_date || t.value_date || t.transaction_date || "",
      value_date: t.value_date || undefined,
      amount: signed,
      currency: t.transaction_amount.currency,
      counterparty,
      counterparty_account: clean(other?.iban || other?.other?.identification),
      description: description === counterparty ? undefined : description,
      status: STATUS[t.status] ?? "other",
      balance_after: t.balance_after_transaction && toNumber(t.balance_after_transaction.amount),
      merchant_category_code: clean(t.merchant_category_code),
    });
  }
  return [...result.values()];
}

/**
 * Puts a complete new download together with what was saved. Saved transactions from the downloaded period are
 * replaced. The period starts at the oldest one received, because some banks quietly send less than was asked for
 * and older history must then be kept.
 */
export function merge(saved: StoredTransaction[], fresh: StoredTransaction[], since: string): StoredTransaction[] {
  const oldest = fresh.reduce((date, t) => (t.date && t.date < date ? t.date : date), "9999");
  const from = oldest > since ? oldest : since;
  const ids = new Set(fresh.map((t) => t.id));
  const kept = saved.filter((t) => t.date < from && t.status !== "pending" && t.status !== "scheduled" && !ids.has(t.id));
  return [...kept, ...fresh].sort((a, b) => a.date.localeCompare(b.date));
}

export type TransferBasis = "account_number" | "matching_amount";

/** Finds transfers between the user's own accounts: by account number, otherwise by an opposite amount within three days. */
export function findOwnTransfers(accounts: Account[]): Map<StoredTransaction, TransferBasis> {
  type Item = { t: StoredTransaction; account: Account; other?: string };
  const own = new Set(accounts.flatMap((a) => (a.number ? [compact(a.number)] : [])));
  const items: Item[] = accounts.flatMap((account) => account.transactions.map((t) => ({ t, account, other: t.counterparty_account && compact(t.counterparty_account) })));
  const names = (i: Item) => i.other !== undefined && own.has(i.other);
  const found = new Map<StoredTransaction, TransferBasis>();
  for (const i of items) if (names(i)) found.set(i.t, "account_number");

  const incoming = Map.groupBy(
    items.filter((i) => i.t.amount > 0),
    (i) => `${i.t.currency} ${i.t.amount}`,
  );
  const pairs: Array<{ a: Item; b: Item; days: number; byNumber: boolean }> = [];
  for (const a of items) {
    if (a.t.amount >= 0) continue;
    for (const b of incoming.get(`${a.t.currency} ${-a.t.amount}`) ?? []) {
      const days = Math.abs(Date.parse(a.t.date) - Date.parse(b.t.date)) / DAY;
      if (a.account === b.account || !(days <= 3)) continue;
      // A side that names an own account belongs to that account only.
      const fits = (from: Item, to: Item) => !names(from) || from.other === compact(to.account.number ?? "");
      if (!fits(a, b) || !fits(b, a)) continue;
      // Both sides name somebody else, so this is no transfer.
      const byNumber = names(a) || names(b);
      if (a.other && b.other && !byNumber) continue;
      pairs.push({ a, b, days, byNumber });
    }
  }
  pairs.sort((x, y) => Number(y.byNumber) - Number(x.byNumber) || x.days - y.days);
  const used = new Set<StoredTransaction>();
  for (const { a, b, byNumber } of pairs) {
    if (used.has(a.t) || used.has(b.t)) continue;
    for (const { t } of [a, b]) {
      used.add(t);
      if (!found.has(t)) found.set(t, byNumber ? "account_number" : "matching_amount");
    }
  }
  return found;
}
