import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { readFile, writeFile, copyFile, mkdir } from "node:fs/promises";
import { resolve, dirname, relative } from "node:path";
import { pbkdf2Sync, createDecipheriv, randomBytes, webcrypto } from "node:crypto";

const ROOT = resolve(import.meta.dirname, "..");
const rl = createInterface({ input, output });

async function hiddenQuestion(label) {
  if (!input.isTTY || !input.setRawMode) return rl.question(label);
  rl.pause();
  return new Promise((resolveValue, reject) => {
    let value = "";
    output.write(label);
    input.setRawMode(true);
    input.resume();
    input.setEncoding("utf8");
    const cleanup = () => {
      input.off("data", onData);
      input.setRawMode(false);
      input.pause();
      output.write("\n");
      rl.resume();
    };
    const onData = (chunk) => {
      for (const character of chunk) {
        if (character === "\u0003") { cleanup(); reject(new Error("操作已取消。")); return; }
        if (character === "\r" || character === "\n") { cleanup(); resolveValue(value); return; }
        if (character === "\u007f") {
          if (value) { value = value.slice(0, -1); output.write("\b \b"); }
        } else if (character >= " ") {
          value += character;
          output.write("*");
        }
      }
    };
    input.on("data", onData);
  });
}

function decryptMaterial(encrypted, contentKey) {
  try {
    const salt = Buffer.from(encrypted.salt, "base64");
    const iv = Buffer.from(encrypted.iv, "base64");
    const combined = Buffer.from(encrypted.ciphertext, "base64");
    const key = pbkdf2Sync(Buffer.from(contentKey, "utf8"), salt, 200_000, 32, "sha256");
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(combined.subarray(-16));
    const payload = JSON.parse(Buffer.concat([decipher.update(combined.subarray(0, -16)), decipher.final()]).toString("utf8"));
    const url = new URL(payload.baiduLink);
    if (url.protocol !== "https:" || !/(^|\.)baidu\.com$/i.test(url.hostname)) throw new Error();
    return payload;
  } catch {
    throw new Error("内容加密密钥无法解密全部资料。请先确保所有资料使用同一个密钥。");
  }
}

async function backupAndWrite(path, value) {
  await mkdir(dirname(path), { recursive: true });
  try {
    await readFile(path);
    const stamp = new Date().toISOString().replace(/[.:]/g, "-");
    await copyFile(path, `${path}.${stamp}.backup.json`);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

async function createAdminSlot(id, password, secrets) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const keyMaterial = await webcrypto.subtle.importKey("raw", new TextEncoder().encode(password), { name: "PBKDF2" }, false, ["deriveKey"]);
  const vaultKey = await webcrypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 300_000 },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"]
  );
  const ciphertext = await webcrypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    vaultKey,
    new TextEncoder().encode(JSON.stringify(secrets))
  );
  return {
    id,
    iterations: 300_000,
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
    ciphertext: Buffer.from(ciphertext).toString("base64")
  };
}

async function main() {
  console.log("\n首次签名系统初始化\n此操作会验证资料的统一内容密钥，并生成签名密钥对。\n");
  const defaultMain = resolve(ROOT, "..");
  const answer = (await rl.question(`资料网站项目目录（默认 ${defaultMain}）：`)).trim();
  const mainRoot = resolve(answer || defaultMain);
  const materialsPath = resolve(mainRoot, "data/materials.json");
  const materials = JSON.parse(await readFile(materialsPath, "utf8"));
  if (!Array.isArray(materials) || !materials.length) throw new Error("materials.json 中没有资料。");

  const contentKey = (await hiddenQuestion("当前所有资料使用的统一内容加密密钥：")).trim();
  if (!/^[A-Za-z0-9-]{4,128}$/.test(contentKey)) throw new Error("内容密钥格式无效。");
  materials.forEach((item) => decryptMaterial(item.encrypted, contentKey));
  console.log(`已验证 ${materials.length} 份资料。`);

  const adminPassword1 = await hiddenQuestion("设置管理员 1 的登录密码（建议至少 16 位）：");
  const confirmation1 = await hiddenQuestion("再次输入管理员 1 密码：");
  if (adminPassword1 !== confirmation1) throw new Error("管理员 1 两次输入的密码不一致。");
  const adminPassword2 = await hiddenQuestion("设置管理员 2 的登录密码（建议至少 16 位）：");
  const confirmation2 = await hiddenQuestion("再次输入管理员 2 密码：");
  if (adminPassword2 !== confirmation2) throw new Error("管理员 2 两次输入的密码不一致。");
  if (adminPassword1.length < 12 || adminPassword2.length < 12) throw new Error("两个管理员密码都至少需要 12 位，建议使用随机密码。");
  if (adminPassword1 === adminPassword2) throw new Error("两个管理员密码必须不同。");

  const pair = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const privateKey = await webcrypto.subtle.exportKey("jwk", pair.privateKey);
  const publicKey = await webcrypto.subtle.exportKey("jwk", pair.publicKey);
  const secrets = { privateKey, contentKey, createdAt: new Date().toISOString() };
  const accounts = await Promise.all([
    createAdminSlot("admin-1", adminPassword1, secrets),
    createAdminSlot("admin-2", adminPassword2, secrets)
  ]);

  const vaultPath = resolve(ROOT, "data/admin-vault.json");
  const authPath = resolve(mainRoot, "data/site-auth.json");
  await backupAndWrite(vaultPath, {
    configured: true,
    version: 2,
    accounts
  });
  await backupAndWrite(authPath, { version: 1, algorithm: "ECDSA-P256-SHA256", publicKey });

  console.log("\n初始化成功。\n");
  console.log(`管理网站配置：${relative(ROOT, vaultPath)}`);
  console.log(`资料网站公钥配置：${authPath}`);
  console.log("两个管理员密码都没有写入文件，请分别妥善保存。任意一个密码都可以登录管理网站。");
}

main().catch((error) => { console.error(`\n初始化失败：${error.message}`); process.exitCode = 1; }).finally(() => rl.close());
