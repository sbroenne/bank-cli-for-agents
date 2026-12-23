// Keys that are tied to this computer's security chip. There is deliberately no weaker fallback.
import { spawn } from "node:child_process";
import { constants, createPublicKey, publicEncrypt } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CliError, EXIT } from "./errors.ts";

/** What is saved next to the data. Useless on any other computer. */
export interface ChipKeys {
  /** The public half of the Enable Banking key, PEM. */
  publicKey: string;
  [part: string]: string;
}

export interface Chip {
  create(): Promise<ChipKeys>;
  /** RS256 signature. */
  sign(keys: ChipKeys, message: Buffer): Promise<Buffer>;
  lock(keys: ChipKeys, secret: Buffer): Promise<string>;
  unlock(keys: ChipKeys, locked: string): Promise<Buffer>;
  remove(): Promise<void>;
}

const unavailable = () =>
  new CliError(
    "security_chip_unavailable",
    EXIT.needsUser,
    "This computer's security chip could not be used. Nothing was saved in a weaker way.",
    "Ask the user to check that the security chip (TPM on Windows, Secure Enclave on Mac) is present and switched on.",
  );

const keyMissing = () =>
  new CliError(
    "key_missing",
    EXIT.needsUser,
    "The key for this computer is missing or no longer works. The security chip may have been reset.",
    "Ask the user to run: bank-cli-for-agents setup --start-over",
  );

/** Runs a fixed program with the request on stdin. The reply is JSON on stdout; anything else counts as a failure. */
function call(file: string, args: string[], request: Record<string, string>, env: NodeJS.ProcessEnv): Promise<Record<string, string>> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { env, stdio: ["pipe", "pipe", "ignore"], windowsHide: true, timeout: 120_000 });
    let out = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (out += chunk));
    child.stdin.on("error", () => {});
    child.on("error", () => reject(unavailable()));
    child.on("close", (code) => {
      try {
        const reply = JSON.parse(out) as Record<string, string>;
        if (reply.error === "key_missing") return reject(keyMissing());
        if (code !== 0 || reply.error) return reject(unavailable());
        resolve(reply);
      } catch {
        reject(unavailable());
      }
    });
    child.stdin.end(JSON.stringify(request));
  });
}

const b64 = (s: string) => Buffer.from(s, "base64");
const pem = (der: string, type: "spki" | "pkcs1") => createPublicKey({ key: b64(der), format: "der", type }).export({ type: "spki", format: "pem" }) as string;

// --- Windows ---

// Runs in the Windows PowerShell that ships with Windows. No double quotes, so that it can be passed as one argument.
const WINDOWS_SCRIPT = `
$ErrorActionPreference = 'Stop'
$env:PSModulePath = $PSHOME + '\\Modules'
try {
  $in = [Console]::In.ReadToEnd() | ConvertFrom-Json
  Add-Type -AssemblyName System.Core
  $provider = New-Object Security.Cryptography.CngProvider $in.provider
  $signName = $in.name + '-sign'
  $lockName = $in.name + '-lock'
  function Remove-Key($name) {
    if ([Security.Cryptography.CngKey]::Exists($name, $provider)) { [Security.Cryptography.CngKey]::Open($name, $provider).Delete() }
  }
  function New-Key($name, $usage) {
    Remove-Key $name
    $p = New-Object Security.Cryptography.CngKeyCreationParameters
    $p.Provider = $provider
    $p.ExportPolicy = [Security.Cryptography.CngExportPolicies]::None
    $p.KeyUsage = $usage
    $p.Parameters.Add((New-Object Security.Cryptography.CngProperty 'Length', ([BitConverter]::GetBytes(2048)), ([Security.Cryptography.CngPropertyOptions]::None)))
    $key = [Security.Cryptography.CngKey]::Create([Security.Cryptography.CngAlgorithm]::Rsa, $name, $p)
    $rsa = New-Object Security.Cryptography.RSACng $key
    $pub = $rsa.ExportParameters($false)
    @{ n = [Convert]::ToBase64String($pub.Modulus); e = [Convert]::ToBase64String($pub.Exponent) }
  }
  function Open-Key($name) {
    if (-not [Security.Cryptography.CngKey]::Exists($name, $provider)) { throw 'key_missing' }
    New-Object Security.Cryptography.RSACng ([Security.Cryptography.CngKey]::Open($name, $provider))
  }
  $out = @{}
  switch ($in.op) {
    'create' {
      $s = New-Key $signName ([Security.Cryptography.CngKeyUsages]::Signing)
      $l = New-Key $lockName ([Security.Cryptography.CngKeyUsages]::Decryption)
      $out = @{ signN = $s.n; signE = $s.e; lockN = $l.n; lockE = $l.e }
    }
    'sign' {
      $sig = (Open-Key $signName).SignData([Convert]::FromBase64String($in.data), [Security.Cryptography.HashAlgorithmName]::SHA256, [Security.Cryptography.RSASignaturePadding]::Pkcs1)
      $out.data = [Convert]::ToBase64String($sig)
    }
    'unlock' {
      $out.data = [Convert]::ToBase64String((Open-Key $lockName).Decrypt([Convert]::FromBase64String($in.data), [Security.Cryptography.RSAEncryptionPadding]::OaepSHA256))
    }
    'remove' { Remove-Key $signName; Remove-Key $lockName }
    default { throw 'unknown' }
  }
  [Console]::Out.Write(($out | ConvertTo-Json -Compress))
} catch {
  if ($_.Exception.Message -eq 'key_missing') { $e = 'key_missing' } else { $e = 'failed' }
  [Console]::Out.Write((@{ error = $e } | ConvertTo-Json -Compress))
  exit 1
}
`;

export function windowsChip(name = "bank-cli-for-agents", provider = "Microsoft Platform Crypto Provider"): Chip {
  const root = process.env.SystemRoot ?? "C:\\Windows";
  const shell = join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  // Only what PowerShell needs. The script itself limits add-ons to the ones that come with Windows: safer, and much faster.
  const env: NodeJS.ProcessEnv = {};
  for (const k of ["SystemRoot", "windir", "TEMP", "TMP", "USERPROFILE", "LOCALAPPDATA", "APPDATA"]) if (process.env[k]) env[k] = process.env[k];
  const run = (op: string, data = "") => call(shell, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", WINDOWS_SCRIPT], { op, name, provider, data }, env);
  const publicPem = (n: string, e: string) =>
    createPublicKey({ key: { kty: "RSA", n: b64(n).toString("base64url"), e: b64(e).toString("base64url") }, format: "jwk" }).export({ type: "spki", format: "pem" }) as string;
  return {
    async create() {
      const r = await run("create");
      return { publicKey: publicPem(r.signN, r.signE), lockPublicKey: publicPem(r.lockN, r.lockE) };
    },
    sign: async (_keys, message) => b64((await run("sign", message.toString("base64"))).data),
    lock: async (keys, secret) => publicEncrypt({ key: keys.lockPublicKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, secret).toString("base64"),
    unlock: async (_keys, locked) => b64((await run("unlock", locked)).data),
    remove: async () => void (await run("remove")),
  };
}

// --- Mac ---

/** Our own small helper, see helper/main.swift. The Enable Banking key never leaves it. */
export function macChip(helper = fileURLToPath(new URL("../helper/bin/bank-key-helper", import.meta.url))): Chip {
  const run = (op: string, request: Record<string, string> = {}) => call(helper, [], { op, ...request }, {});
  return {
    async create() {
      const r = await run("create");
      return { publicKey: pem(r.publicKey, "pkcs1"), chipKey: r.chipKey, lockedKey: r.lockedKey };
    },
    sign: async (keys, message) => b64((await run("sign", { chipKey: keys.chipKey, lockedKey: keys.lockedKey, data: message.toString("base64") })).data),
    lock: async (keys, secret) => (await run("lock", { chipKey: keys.chipKey, data: secret.toString("base64") })).data,
    unlock: async (keys, locked) => b64((await run("unlock", { chipKey: keys.chipKey, data: locked })).data),
    // Nothing stays in the Mac's chip: without the saved parts the key is gone.
    remove: async () => {},
  };
}

export function computerChip(): Chip {
  if (process.platform === "win32") return windowsChip();
  if (process.platform === "darwin") return macChip();
  throw new CliError("unsupported_computer", EXIT.needsUser, "Only Windows and Mac are supported.", "Ask the user to run this on a Windows or Mac computer.");
}
