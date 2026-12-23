import assert from "node:assert/strict";
import { test } from "node:test";
import type { Balance } from "../src/bank.ts";
import { clean, findOwnTransfers, hideNumbers, merge, readBalances, readTransactions } from "../src/data.ts";
import type { Account } from "../src/store.ts";
import { booking } from "./world.ts";

const balance = (type: string, amount: string, more: Partial<Balance> = {}): Balance => ({ balance_type: type, balance_amount: { currency: "EUR", amount }, ...more });

test("available money is never shown as the balance", () => {
  const result = readBalances([balance("ITAV", "1500"), balance("XPCD", "480")]);
  assert.equal(result.balance, null);
  assert.equal(result.available, 1500);
  assert.match(result.warning!, /overdraft/);
  assert.deepEqual(result.other_balances, [{ type: "XPCD", amount: 480, currency: "EUR" }]);
});

test("the newest real balance wins", () => {
  const result = readBalances([balance("CLAV", "900"), balance("CLBD", "1", { reference_date: "2026-01-01" }), balance("CLBD", "2", { reference_date: "2026-01-02" })]);
  assert.equal(result.balance, 2);
  assert.equal(result.balance_date, "2026-01-02");
  assert.equal(result.warning, null);
});

test("money out is negative whichever sign the bank uses, and cancelled items are left out", () => {
  const already = booking("2026-01-01", -5);
  already.transaction_amount.amount = "-5";
  const list = readTransactions("a", [booking("2026-01-01", -5, { note: "x" }), already, booking("2026-01-01", 7), booking("2026-01-01", 9, { status: "RJCT" })]);
  assert.deepEqual(list.map((t) => t.amount), [-5, -5, 7]);
});

test("identical purchases both stay and keep their ids, the same entry twice does not", () => {
  const twice = [booking("2026-01-01", -3), booking("2026-01-01", -3)];
  const ids = readTransactions("a", twice).map((t) => t.id);
  assert.equal(new Set(ids).size, 2);
  assert.deepEqual(readTransactions("a", twice).map((t) => t.id), ids);
  const entry = booking("2026-01-01", -3, { entry_reference: "E1" });
  assert.equal(readTransactions("a", [entry, entry]).length, 1);
});

test("history is kept when the bank sends less than was asked for, or nothing", () => {
  const saved = readTransactions("a", [booking("2025-01-01", -1), booking("2026-03-01", -2)]);
  const fresh = readTransactions("a", [booking("2026-02-01", -3)]);
  assert.deepEqual(merge(saved, fresh, "2024-01-01").map((t) => t.amount), [-1, -3]);
  assert.deepEqual(merge(saved, [], "2024-01-01").map((t) => t.amount), [-1, -2]);
});

test("invisible characters are removed", () => {
  assert.equal(clean("pay\u202E me\u200B\u0007 \u{E0041}now\n please\uFE0F"), "pay me now please");
});

test("numbers in text are hidden, dates and short numbers stay", () => {
  assert.equal(hideNumbers("NL91 ABNA 0417 1643 00 Rent"), "[number hidden] Rent");
  assert.equal(hideNumbers("de89370400440532013000"), "[number hidden]");
  assert.equal(hideNumbers("from 12-34-5/6 on 2026-01-31, invoice 4711", ["123456"]), "from [number hidden] on 2026-01-31, invoice 4711");
});

function accounts(...lists: Array<Array<[date: string, amount: number, other?: string]>>): Account[] {
  return lists.map((list, i) => ({
    id: `a${i}`,
    uid: "",
    session_id: "",
    bank: "",
    country: "",
    currency: "EUR",
    number: `OWN000${i}`,
    transactions: readTransactions(`a${i}`, list.map(([date, amount, other]) => booking(date, amount, { [amount < 0 ? "creditor_account" : "debtor_account"]: other && { iban: other } }))),
  }));
}
const transfers = (list: Account[]) => {
  const found = findOwnTransfers(list);
  return list.map((a) => a.transactions.map((t) => found.get(t) ?? null));
};

test("own transfers are found when only one side names the account", () => {
  assert.deepEqual(transfers(accounts([["2026-01-01", -50, "OWN0001"]], [["2026-01-02", 50]])), [["account_number"], ["account_number"]]);
  assert.deepEqual(transfers(accounts([["2026-01-01", -50]], [["2026-01-02", 50, "own 0000"]])), [["account_number"], ["account_number"]]);
});

test("own transfers are found by amount, each used once, closest date first", () => {
  assert.deepEqual(transfers(accounts([["2026-01-01", -50], ["2026-01-03", -50]], [["2026-01-03", 50]])), [[null, "matching_amount"], ["matching_amount"]]);
});

test("payments to and from other people are not own transfers", () => {
  assert.deepEqual(transfers(accounts([["2026-01-01", -50, "LANDLORD"]], [["2026-01-01", 50, "FRIEND"]])), [[null], [null]]);
  assert.deepEqual(transfers(accounts([["2026-01-01", -50]], [["2026-01-09", 50]])), [[null], [null]]);
  assert.deepEqual(transfers(accounts([["2026-01-01", -50], ["2026-01-01", 50]])), [[null, null]]);
  // Names account 2, so the same amount arriving on account 1 is something else.
  assert.deepEqual(transfers(accounts([["2026-01-01", -50, "OWN0002"]], [["2026-01-01", 50]], [])), [["account_number"], [null], []]);
});
