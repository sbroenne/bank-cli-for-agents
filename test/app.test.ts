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

test("setup, connect, accounts and export work together", async () => {
  using w = new World();
  const setup = await w.setup();
  assert.equal(setup.code, 0, setup.err);
  assert.match(setup.out, /BEGIN PUBLIC KEY/);
  assert.match(setup.out, /\/blob\/main\/SETUP\.md\n/);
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
      number: IBAN_A,
      currency: "EUR",
      balance: 100.5,
      balance_date: "2026-06-14",
      available: null,
      other_balances: [],
      warning: null,
      access_days_left: 90,
    },
  );
  const exported = await w.run("export");
  assert.equal(exported.code, 0);
  const { since, accounts: list, transactions } = exported.json();
  assert.equal(since, "2026-03-17");
  assert.equal(list[0].oldest, "2026-06-01");
  assert.equal(transactions[0].amount, -12.34);
  assert.equal(transactions[0].counterparty, "Example Shop");
  assert.equal(transactions[0].description, "Order 5");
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

test("renewing access lists the account once and ends the old access", async () => {
  using w = await World.connected(account(1, IBAN_A));
  w.interactive = true;
  const renewed = await w.connect([account(2, IBAN_A)]);
  assert.equal(renewed.code, 0, renewed.err);
  assert.deepEqual(w.sessionsEnded, [uuid(100)]);
  assert.equal((await w.run("accounts")).json().accounts.length, 1);
});

test("export reads every page, and gives no half list when a later page fails", async () => {
  const transactions = Array.from({ length: 5 }, (_, i) => booking(`2026-06-0${i + 1}`, -1));
  using w = await World.connected(account(1, IBAN_A, { transactions }), account(2, IBAN_B, { transactions: [booking("2026-06-01", -9)] }));
  w.pageSize = 2;
  w.failures = [{ match: "continuation_key=4", status: 500, body: "{}" }];
  const failed = await w.run("export");
  assert.equal(failed.code, 5);
  assert.deepEqual(failed.json().transactions.map((t: { amount: number }) => t.amount), [-9]);
  assert.equal(failed.json().problems.length, 1);
  w.failures = [];
  assert.equal((await w.run("export")).json().transactions.length, 6);
});

test("export leaves out what is older than asked for, but says how far back the bank went", async () => {
  // Without a booking date the made-up bank sends it whatever date was asked for.
  using w = await World.connected(account(1, IBAN_A, { transactions: [booking("", -1, { booking_date: undefined, value_date: "2026-01-01" }), booking("2026-06-10", -2)] }));
  const result = (await w.run("export", "--since", "2026-06-01")).json();
  assert.deepEqual(result.transactions.map((t: { amount: number }) => t.amount), [-2]);
  assert.equal(result.accounts[0].oldest, "2026-01-01");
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
  const result = await w.run("export");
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
  assert.equal((await w.run("export")).code, 3);
  assert.equal(w.requests.length, 0);
});

test("a refusal while access is still valid does not send the user to the bank login", async () => {
  using w = await World.connected(account(1, IBAN_A));
  w.failures = [{ match: "/balances", status: 400, body: '{"error":"ASPSP_ERROR"}' }];
  assert.equal((await w.run("accounts")).json().problems[0].code, "bank_failed");
});

test("account numbers and payment text are passed through", async () => {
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
  const output = (await w.run("export")).out + (await w.run("accounts")).out;
  for (const part of ["GB33BUKB20201555555555", "GB33 BUKB 2020 1555 5555 55", "DE02 1203 0000 0000 2020 51", "4111 1111 1111 1111", "12345678", "invoice 4711"])
    assert.ok(output.includes(part), part);
});

test("export can read only the selected bank", async () => {
  using w = new World();
  await w.setup();
  await w.connect([account(1, IBAN_A, { transactions: [booking("2026-06-01", -1)] })], "Example Bank");
  await w.connect([account(2, IBAN_B, { transactions: [booking("2026-06-01", -2)] })], "Other Bank");
  w.interactive = false;
  w.requests = [];

  const result = await w.run("export", "--bank", "example");
  assert.equal(result.code, 0, result.err);
  assert.deepEqual(result.json().accounts.map((a: { bank: string }) => a.bank), ["Example Bank"]);
  assert.deepEqual(result.json().transactions.map((t: { amount: number }) => t.amount), [-1]);
  assert.ok(!w.requests.some((request) => request.includes(uuid(2))));
});

test("when the only bank asked for fails, the result does not count as partly worked", async () => {
  using w = new World();
  await w.setup();
  await w.connect([account(1, IBAN_A)], "Example Bank");
  await w.connect([account(2, IBAN_B)], "Other Bank");
  w.interactive = false;
  w.failures = [{ match: `${uuid(1)}/transactions`, status: 401, body: '{"error":"EXPIRED_SESSION"}' }];
  assert.equal((await w.run("export", "--bank", "example")).code, 3);
  w.failures = [{ match: `${uuid(1)}/transactions`, status: 500, body: "{}" }];
  assert.equal((await w.run("export", "--bank", "example")).code, 4);
  assert.equal((await w.run("export")).code, 5);
});

test("transactions are not saved, nothing readable is on disk, and a copy without the chip is useless", async () => {
  using w = await World.connected(account(1, IBAN_A, { transactions: [booking("2026-06-01", -5, { creditor: { name: "Example Shop" } })] }));
  const before = readFileSync(join(w.dataDir, "data.enc"));
  await w.run("export");
  assert.deepEqual(readFileSync(join(w.dataDir, "data.enc")), before);
  assert.deepEqual(readdirSync(w.dataDir).sort(), ["data.enc", "key.json"]);
  const files = readdirSync(w.dataDir).map((f) => readFileSync(join(w.dataDir, f), "latin1")).join();
  for (const secret of ["Example Shop", IBAN_A, "Example Bank", APP_ID, uuid(1), uuid(100), "PRIVATE"]) assert.ok(!files.includes(secret), secret);
  for (const token of w.tokens) assert.ok(!files.includes(token));

  w.chip = fakeChip();
  assert.equal((await w.run("export")).code, 1);
});

test("damaged saved data gives a clear answer", async () => {
  using w = await World.connected(account(1, IBAN_A));
  const path = join(w.dataDir, "data.enc");
  const content = readFileSync(path);
  content[content.length - 1] ^= 1;
  writeFileSync(path, content);
  const result = await w.run("export");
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

test("when a command for the user fails, it speaks to the user and shows where to find help", async () => {
  using w = new World();
  await w.setup();
  w.failures = [{ match: "POST /sessions", status: 400, body: '{"error":"NO_ACCOUNTS_ADDED"}' }];
  const { err } = await w.connect([]);
  assert.match(err, /\nLink your accounts there, then connect again\.\n/);
  assert.match(err, /\/SETUP\.md#if-something-doesnt-work\n$/);
  assert.match(readFileSync(new URL("../SETUP.md", import.meta.url), "utf8"), /^## If something doesn't work$/m);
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
  for (const argv of [["exprot"], ["export", "--full"], ["export", "extra"], ["export", "--since", "2026-02-31"], ["export", "--since", "2027-01-01"], ["connect", "x"], ["connect", "x", "--country", "Germany"]]) {
    const result = await w.run(...argv);
    assert.equal(result.code, 2, argv.join(" "));
    assert.equal(result.out, "");
    assert.equal(result.error().code, "wrong_usage");
  }
  assert.match((await w.run("exprot")).error().message, /export/);
});

test("help works everywhere, before setup", async () => {
  using w = new World();
  for (const argv of [[], ["--help"], ...["setup", "connect", "accounts", "export", "disconnect"].map((c) => [c, "--help"])]) {
    const result = await w.run(...argv);
    assert.equal(result.code, 0);
    assert.equal(result.err, "");
    assert.match(result.out, /^Usage: bank-cli-for-agents/);
  }
});

test("messages show the command the way it was started", async () => {
  using w = new World();
  w.command = "npx bank-cli-for-agents@1.2.3";
  assert.match((await w.run("export", "--help")).out, /Usage: npx bank-cli-for-agents@1\.2\.3 export/);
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
  const all = [connect, await w.run("accounts"), await w.run("export")].map((r) => r.out + r.err).join();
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
  w.interactive = true;
  w.answers = ["yes", "yes"];
  writeFileSync(join(w.dataDir, "lock"), String(process.pid));
  assert.match((await w.run("disconnect", "Example Bank")).err, /Another command/);
  writeFileSync(join(w.dataDir, "lock"), "999999999");
  assert.equal((await w.run("disconnect", "Example Bank")).code, 0);
});

test("disconnect asks, ends access and deletes only that bank; if ending fails nothing is deleted", async () => {
  using w = await World.connected(account(1, IBAN_A));
  w.interactive = true;
  await w.connect([account(2, IBAN_B)], "Other Bank");
  w.answers = ["no"];
  await w.run("disconnect", "Other Bank");
  assert.equal((await w.run("accounts")).json().accounts.length, 2);
  w.answers = ["yes"];
  w.failures = [{ match: "DELETE", status: 500, body: "{}" }];
  assert.equal((await w.run("disconnect", "Other Bank")).code, 4);
  assert.equal((await w.run("accounts")).json().accounts.length, 2);
  w.answers = ["yes"];
  w.failures = [];
  assert.equal((await w.run("disconnect", "other")).code, 0);
  assert.deepEqual((await w.run("accounts")).json().accounts.map((a: { bank: string }) => a.bank), ["Example Bank"]);
  assert.deepEqual(w.sessionsEnded, [uuid(101)]);
});
