// Runs the real key code. The names are for tests only, so the user's own keys are never touched.
import assert from "node:assert/strict";
import { randomBytes, verify } from "node:crypto";
import { existsSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { macChip, windowsChip, type Chip } from "../src/chip.ts";

async function check(t: TestContext, chip: Chip) {
  t.after(() => chip.remove());
  const keys = await chip.create();
  assert.match(keys.publicKey, /BEGIN PUBLIC KEY/);
  assert.doesNotMatch(JSON.stringify(keys), /PRIVATE/);

  const message = Buffer.from("made-up message");
  assert.ok(verify("sha256", message, keys.publicKey, await chip.sign(keys, message)));

  const secret = randomBytes(32);
  const locked = await chip.lock(keys, secret);
  assert.ok(!Buffer.from(locked, "base64").includes(secret));
  assert.deepEqual(await chip.unlock(keys, locked), secret);

  const changed = Buffer.from(locked, "base64");
  changed[changed.length - 1] ^= 1;
  await assert.rejects(chip.unlock(keys, changed.toString("base64")));
  return keys;
}

const windows = process.platform === "win32";
const testName = `bank-cli-for-agents-test-${process.pid}`;

test("Windows keys (software stand-in for the chip)", { skip: !windows && "only on Windows" }, async (t) => {
  const chip = windowsChip(testName, "Microsoft Software Key Storage Provider");
  const keys = await check(t, chip);
  await chip.remove();
  await assert.rejects(chip.sign(keys, Buffer.from("x")), { code: "key_missing" });
});

test("Windows keys in the real security chip", { skip: (!windows && "only on Windows") || (!process.env.TEST_REAL_CHIP && "set TEST_REAL_CHIP=1 to run") }, async (t) => {
  await check(t, windowsChip(`${testName}-real`));
});

test("Windows without a usable chip stops with a clear message", { skip: !windows && "only on Windows" }, async () => {
  await assert.rejects(windowsChip(testName, "No Such Provider").create(), { code: "security_chip_unavailable" });
});

const mac = process.platform === "darwin";
const testHelper = process.env.TEST_MAC_HELPER;

test("Mac keys (software stand-in for the chip)", { skip: (!mac && "only on Mac") || (!testHelper && "set TEST_MAC_HELPER to the test build of the helper") }, async (t) => {
  const chip = macChip(testHelper);
  const keys = await check(t, chip);
  await assert.rejects(chip.unlock(keys, keys.lockedKey), "the bank key must never be handed out");
});

test("Mac keys with the published helper", { skip: !mac && "only on Mac" }, async (t) => {
  assert.ok(existsSync(fileURLToPath(new URL("../helper/bin/bank-key-helper", import.meta.url))), "run npm run build:mac-helper first");
  try {
    const chip = macChip();
    const keys = await check(t, chip);
    await assert.rejects(chip.unlock(keys, keys.lockedKey), "the bank key must never be handed out");
  } catch (err) {
    // Some test machines have no Secure Enclave. Then it must refuse, not fall back to something weaker.
    if ((err as { code?: string }).code !== "security_chip_unavailable" || process.env.TEST_REAL_CHIP) throw err;
    t.diagnostic("no Secure Enclave here: the helper refused, as it should");
  }
});
