import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { REDIRECT } from "../src/app.ts";
import { Bank } from "../src/bank.ts";
import { CliError } from "../src/errors.ts";
import { account, APP_ID, booking, fakeChip, uuid, World } from "./world.ts";

const IBAN_A = "DE02120300000000202051";
const IBAN_B = "DE02500105170137075030";

test("setup, connect, accounts, fetch and show work together", async () => {
  using w = new World();
  const setup = await w.setup();
  assert.equal(setup.code, 0, setup.err);
  assert.match(setup.out, /BEGIN PUBLIC KEY/);
  assert.doesNotMatch(setup.out, /PRIVATE/);
  const connect = await w.connect([account(1, IBAN_A, { transactions: [booking("2026-06-01", -12.34, { creditor: { name: "Example Shop" }, remittance_information: ["Order 5"] })] })]);
  assert.equal(connect.code, 0, connect.err);

  w.interactive = false;
  const accounts = await w.run("accounts");
  assert.equal(accounts.code, 0);
  assert.deepEqual(
    { ...accounts.json().accounts[0], id: "x" },
    {
      id: "x",
      bank: "Example Bank",
      country: "DE",
      name: "Account 1",
      type: "CACC",
      number: "****2051",
      currency: "EUR",
      balance: 100.5,
      balance_date: "2026-06-14",
      available: null,
      other_balances: [],
      warning: null,
      access_days_left: 90,
    },
  );
  const fetched = await w.run("fetch");
  assert.equal(fetched.code, 0);
  assert.equal(fetched.json().accounts[0].new, 1);

  w.requests = [];
  const show = (await w.run("show")).json();
  assert.equal(w.requests.length, 0, "show must not contact the bank");
  assert.equal(show.transactions[0].amount, -12.34);
  assert.equal(show.transactions[0].counterparty, "Example Shop");
  assert.equal(show.transactions[0].description, "Order 5");
});

test("connect asks for 90 days, and never more than the bank allows", async () => {
  using w = new World();
  await w.setup();
  const days = () => (Date.parse((w.bodies.find((b) => (b as { access?: object }).access) as { access: { valid_until: string } }).access.valid_until) - w.now) / 86_400_000;
  await w.connect([account(1, IBAN_A)]);
  assert.equal(days(), 90);
  w.bodies = [];
  await w.connect([account(1, IBAN_A)], "Example Bank", "--days", "365");
  assert.ok(days() < 180 && days() > 179);
});

test("the login code is only used when the pasted address belongs to this login", async () => {
  using w = new World();
  await w.setup();
  w.logins.push([account(1, IBAN_A)]);
  w.answers = [`${REDIRECT}?state=someone-else&code=stolen`, (o) => World.paste(o).replace("https://localhost:8765", "https://evil.example"), "nonsense"];
  const result = await w.run("connect", "Example Bank", "--country", "DE");
  assert.equal(result.code, 3);
  assert.ok(!w.requests.includes("POST /sessions"));
});

test("an unknown bank name shows similar names and starts no login", async () => {
  using w = new World();
  await w.setup();
  const result = await w.run("connect", "other", "--country", "DE");
  assert.equal(result.code, 2);
  assert.match(result.err, /Other Bank\n  Other Bank Business/);
  assert.ok(!w.requests.includes("POST /auth"));
});

test("renewing access lists the account once, keeps its transactions and ends the old access", async () => {
  using w = await World.connected(account(1, IBAN_A, { transactions: [booking("2026-06-01", -5)] }));
  await w.run("fetch");
  w.interactive = true;
  const renewed = await w.connect([account(2, IBAN_A)]);
  assert.equal(renewed.code, 0, renewed.err);
  assert.deepEqual(w.sessionsEnded, [uuid(100)]);
  const show = (await w.run("show")).json();
  assert.equal(show.accounts.length, 1);
  assert.equal(show.transactions.length, 1);
});

test("fetch reads every page, and saves nothing when a later page fails", async () => {
  const transactions = Array.from({ length: 5 }, (_, i) => booking(`2026-06-0${i + 1}`, -1));
  using w = await World.connected(account(1, IBAN_A, { transactions }));
  w.pageSize = 2;
  w.failures = [{ match: "continuation_key=4", status: 500, body: "{}" }];
  assert.equal((await w.run("fetch")).code, 4);
  assert.equal((await w.run("show")).json().transactions.length, 0);
  w.failures = [];
  assert.equal((await w.run("fetch")).code, 0);
  assert.equal((await w.run("show")).json().transactions.length, 5);
});

test("a later fetch replaces what changed, keeps older history and leaves no gap", async () => {
  const a = account(1, IBAN_A, { transactions: [booking("2026-04-01", -1), booking("2026-06-14", -7, { status: "PDNG" })] });
  using w = await World.connected(a);
  await w.run("fetch");
  a.transactions = [booking("2026-06-15", -7)];
  await w.run("fetch");
  const list = (await w.run("show")).json().transactions as Array<{ date: string; status: string }>;
  assert.deepEqual(list.map((t) => [t.date, t.status]), [["2026-04-01", "booked"], ["2026-06-15", "booked"]]);

  w.now += 40 * 86_400_000;
  await w.run("fetch", "--since", "2026-07-20");
  w.requests = [];
  await w.run("fetch");
  assert.match(w.requests[0], /date_from=2026-06-01/);
});

test("one failing account does not hide the others", async () => {
  using w = await World.connected(account(1, IBAN_A), account(2, IBAN_B));
  w.failures = [{ match: `${uuid(1)}/balances`, status: 429, body: '{"error":"ASPSP_RATE_LIMIT_EXCEEDED"}' }];
  const result = await w.run("accounts");
  assert.equal(result.code, 5);
  const { accounts, problems } = result.json();
  assert.equal(accounts.length, 2);
  assert.equal(accounts[0].balance, null);
  assert.equal(accounts[1].balance, 100.5);
  assert.equal(problems.length, 1);
  assert.equal(problems[0].code, "too_many_requests");
  assert.equal(w.requests.filter((r) => r.includes(uuid(1))).length, 1, "must not try again");
});

test("an answer that makes no sense only affects its own account", async () => {
  using w = await World.connected(account(1, IBAN_A, { transactions: [{} as never] }), account(2, IBAN_B));
  const result = await w.run("fetch");
  assert.equal(result.code, 5);
  assert.equal(result.json().problems[0].code, "bank_failed");
});

test("ended access is recognised and the bank is left alone afterwards", async () => {
  using w = await World.connected(account(1, IBAN_A), account(2, IBAN_B));
  w.failures = [
    { match: "/balances", status: 400, body: '{"message":"refused"}' },
    { match: "GET /sessions/", status: 200, body: '{"status":"EXPIRED"}' },
  ];
  const result = await w.run("accounts");
  assert.equal(result.code, 3);
  assert.deepEqual(result.json().problems.map((p: { code: string }) => p.code), ["access_expired", "access_expired"]);
  assert.equal(w.requests.length, 2);

  w.requests = [];
  w.now += 91 * 86_400_000;
  assert.equal((await w.run("fetch")).code, 3);
  assert.equal(w.requests.length, 0);
});

test("a refusal while access is still valid does not send the user to the bank login", async () => {
  using w = await World.connected(account(1, IBAN_A));
  w.failures = [{ match: "/balances", status: 400, body: '{"error":"ASPSP_ERROR"}' }];
  assert.equal((await w.run("accounts")).json().problems[0].code, "bank_failed");
});

test("account numbers are hidden unless --full is given", async () => {
  using w = await World.connected(
    account(1, IBAN_A, {
      name: `Main ${IBAN_A}`,
      transactions: [
        booking("2026-06-01", -5, {
          creditor: { name: "Someone" },
          creditor_account: { iban: "GB33BUKB20201555555555" },
          remittance_information: ["to GB33 BUKB 2020 1555 5555 55 from DE02 1203 0000 0000 2020 51 card 4111 1111 1111 1111 ref 12345678 invoice 4711"],
        }),
      ],
    }),
  );
  await w.run("fetch");
  const hidden = (await w.run("show")).out + (await w.run("accounts")).out;
  for (const part of ["20201555", "2020 1555", "1203", "4111", "12345678"]) assert.ok(!hidden.includes(part), part);
  assert.match(hidden, /invoice 4711/);
  const full = (await w.run("show", "--full")).out;
  assert.ok(full.includes("GB33BUKB20201555555555") && full.includes(IBAN_A));
});

test("nothing readable is on disk, and a copy without the chip is useless", async () => {
  using w = await World.connected(account(1, IBAN_A, { transactions: [booking("2026-06-01", -5, { creditor: { name: "Example Shop" } })] }));
  await w.run("fetch");
  assert.deepEqual(readdirSync(w.dataDir).sort(), ["data.enc", "key.json"]);
  const files = readdirSync(w.dataDir).map((f) => readFileSync(join(w.dataDir, f), "latin1")).join();
  for (const secret of ["Example Shop", IBAN_A, "Example Bank", APP_ID, uuid(1), uuid(100), "PRIVATE"]) assert.ok(!files.includes(secret), secret);
  for (const token of w.tokens) assert.ok(!files.includes(token));

  w.chip = fakeChip();
  assert.equal((await w.run("show")).code, 1);
});

test("damaged saved data gives a clear answer", async () => {
  using w = await World.connected(account(1, IBAN_A));
  const path = join(w.dataDir, "data.enc");
  const content = readFileSync(path);
  content[content.length - 1] ^= 1;
  writeFileSync(path, content);
  const result = await w.run("show");
  assert.equal(result.code, 3);
  assert.equal(result.error().code, "saved_data_damaged");
});

test("without a security chip setup stops and saves nothing", async () => {
  using w = new World();
  w.chip.create = async () => {
    throw new CliError("security_chip_unavailable", 3, "No chip.", "Check it.");
  };
  assert.equal((await w.setup()).code, 3);
  assert.deepEqual(readdirSync(w.dataDir), []);
});

test("an interrupted setup continues with the same key", async () => {
  using w = new World();
  w.answers = ["x", "y", "z"];
  const first = await w.run("setup");
  assert.equal(first.code, 2);

  w.answers = [APP_ID];
  const second = await w.run("setup");
  assert.equal(second.code, 0, second.err);
  assert.equal(second.out.match(/-----BEGIN[^]*?-----END/)?.[0], first.out.match(/-----BEGIN[^]*?-----END/)?.[0]);
});

test("a mistyped application ID is explained and not saved", async () => {
  using w = new World();
  w.failures = [{ match: "/application", status: 403, body: '{"code":403,"message":"Application does not exist"}' }];
  const wrong = await w.setup();
  assert.equal(wrong.code, 3);
  assert.match(wrong.err, /did not accept.*\n.*control panel/);
  assert.match((await w.run("accounts")).err, /Setup was started but not finished/);
  w.failures = [];
  assert.equal((await w.setup()).code, 0);
  assert.equal(w.answers.length, 0, "must ask for the ID again");
});

test("commands for the user never wait when nobody is at the terminal", async () => {
  using w = new World();
  w.interactive = false;
  for (const argv of [["setup"], ["connect", "Example Bank", "--country", "DE"], ["disconnect", "Example Bank"]]) {
    const result = await w.run(...argv);
    assert.equal(result.code, 3);
    assert.equal(result.out, "");
    assert.equal(result.error().code, "person_needed");
  }
});

test("wrong usage is reported as JSON with exit code 2", async () => {
  using w = new World();
  w.interactive = false;
  for (const argv of [["shwo"], ["show", "--fulll"], ["show", "extra"], ["show", "--since", "2026-02-31"], ["fetch", "--since", "2027-01-01"], ["connect", "x"], ["connect", "x", "--country", "Germany"]]) {
    const result = await w.run(...argv);
    assert.equal(result.code, 2, argv.join(" "));
    assert.equal(result.out, "");
    assert.equal(result.error().code, "wrong_usage");
  }
  assert.match((await w.run("shwo")).error().message, /show/);
});

test("help works everywhere, before setup", async () => {
  using w = new World();
  for (const argv of [[], ["--help"], ...["setup", "connect", "accounts", "fetch", "show", "clear", "disconnect"].map((c) => [c, "--help"])]) {
    const result = await w.run(...argv);
    assert.equal(result.code, 0);
    assert.equal(result.err, "");
    assert.match(result.out, /Example:\n  bank-cli-for-agents/);
  }
});

test("messages show the command the way it was started", async () => {
  using w = new World();
  w.command = "npx bank-cli-for-agents@1.2.3";
  assert.match((await w.run("fetch", "--help")).out, /Usage: npx bank-cli-for-agents@1\.2\.3 fetch/);
  w.interactive = false;
  assert.match((await w.run("accounts")).error().next_step, /run: npx bank-cli-for-agents@1\.2\.3 setup$/);
});

test("errors never contain text from the bank, tokens or login codes", async () => {
  using w = new World();
  await w.setup();
  const body = JSON.stringify({ error: "ASPSP_ERROR", message: "secret-from-bank one-time-login-code" });
  w.failures = [{ match: "POST /sessions", status: 400, body }];
  const connect = await w.connect([]);
  assert.equal(connect.code, 4);
  w.failures = [];
  await w.connect([account(1, IBAN_A)]);
  w.interactive = false;
  w.failures = [{ match: "/", status: 500, body }];
  const all = [connect, await w.run("accounts"), await w.run("fetch")].map((r) => r.out + r.err).join();
  assert.doesNotMatch(all, /secret-from-bank|one-time-login-code/);
  for (const token of w.tokens) assert.ok(!all.includes(token));
});

test("only the listed requests can be sent", async () => {
  let sent = 0;
  const chip = fakeChip();
  const bank = new Bank(chip, await chip.create(), APP_ID, (async () => (sent++, Response.json({}))) as typeof fetch, Date.now);
  for (const [method, path] of [["POST", "/payments"], ["GET", "/payments/1"], ["DELETE", "/application"], ["GET", "https://evil.example/application"], ["GET", "//evil.example/application"], ["GET", `/accounts/${uuid(1)}/../../payments`], ["GET", `/accounts/${uuid(1)}/details\n`], ["POST", "/aspsps"]])
    await assert.rejects(bank.request(method, path), { code: "request_blocked" });
  assert.equal(sent, 0);
});

test("switched-off connection checks stop every request", async (t) => {
  using w = await World.connected(account(1, IBAN_A));
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
  t.after(() => delete process.env.NODE_TLS_REJECT_UNAUTHORIZED);
  assert.equal((await w.run("accounts")).error().code, "unsafe_connection");
  assert.equal(w.requests.length, 0);
});

test("two commands cannot change the data at once, and a lock left behind by a crash is ignored", async () => {
  using w = await World.connected(account(1, IBAN_A));
  writeFileSync(join(w.dataDir, "lock"), String(process.pid));
  assert.equal((await w.run("fetch")).error().code, "busy");
  writeFileSync(join(w.dataDir, "lock"), "999999999");
  assert.equal((await w.run("fetch")).code, 0);
});

test("clear deletes transactions but keeps access", async () => {
  using w = await World.connected(account(1, IBAN_A, { transactions: [booking("2026-06-01", -5)] }));
  await w.run("fetch");
  assert.deepEqual((await w.run("clear")).json(), { deleted: 1 });
  assert.equal((await w.run("show")).json().transactions.length, 0);
  assert.equal((await w.run("fetch")).json().accounts[0].new, 1);
});

test("disconnect asks, ends access and deletes only that bank; if ending fails nothing is deleted", async () => {
  using w = await World.connected(account(1, IBAN_A));
  w.interactive = true;
  await w.connect([account(2, IBAN_B)], "Other Bank");
  w.answers = ["no"];
  await w.run("disconnect", "Other Bank");
  assert.equal((await w.run("show")).json().accounts.length, 2);
  w.answers = ["yes"];
  w.failures = [{ match: "DELETE", status: 500, body: "{}" }];
  assert.equal((await w.run("disconnect", "Other Bank")).code, 4);
  assert.equal((await w.run("show")).json().accounts.length, 2);
  w.answers = ["yes"];
  w.failures = [];
  assert.equal((await w.run("disconnect", "other")).code, 0);
  assert.deepEqual((await w.run("show")).json().accounts.map((a: { bank: string }) => a.bank), ["Example Bank"]);
  assert.deepEqual(w.sessionsEnded, [uuid(101)]);
});
