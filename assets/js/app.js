const VAULT_ITERATIONS = 300_000;
const VALID_DAYS = 365;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

const el = {
  authView: document.querySelector("#auth-view"), generatorView: document.querySelector("#generator-view"),
  setupWarning: document.querySelector("#setup-warning"), securityState: document.querySelector("#security-state"),
  form: document.querySelector("#login-form"), password: document.querySelector("#admin-password"),
  togglePassword: document.querySelector("#toggle-password"), loginButton: document.querySelector("#login-button"),
  loginMessage: document.querySelector("#login-message"), generateButton: document.querySelector("#generate-button"),
  result: document.querySelector("#result"), newKey: document.querySelector("#new-key"), copyKey: document.querySelector("#copy-key"),
  copyMessage: document.querySelector("#copy-message"), createdDate: document.querySelector("#created-date"),
  expiresDate: document.querySelector("#expires-date"), logoutButton: document.querySelector("#logout-button")
};

let vault = null;
let signingKey = null;
let contentKey = null;

function base64ToBytes(value) {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function bytesToBase64Url(bytes) {
  let binary = "";
  bytes.forEach((value) => { binary += String.fromCharCode(value); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function deriveVaultKey(password, salt) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(password), { name: "PBKDF2" }, false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: VAULT_ITERATIONS },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"]
  );
}

async function unlockVault(password) {
  const accounts = Array.isArray(vault.accounts) ? vault.accounts : [];
  for (const account of accounts) {
    try {
      const salt = base64ToBytes(account.salt);
      const iv = base64ToBytes(account.iv);
      const key = await deriveVaultKey(password, salt);
      const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, base64ToBytes(account.ciphertext));
      const secrets = JSON.parse(decoder.decode(plaintext));
      if (!secrets.privateKey || !secrets.contentKey) continue;
      signingKey = await crypto.subtle.importKey("jwk", secrets.privateKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
      contentKey = secrets.contentKey;
      return;
    } catch { /* 尝试下一位管理员的加密槽 */ }
  }
  throw new Error("INVALID_PASSWORD");
}

async function initialize() {
  try {
    const response = await fetch("./data/admin-vault.json", { cache: "no-store" });
    if (!response.ok) throw new Error();
    vault = await response.json();
    if (!vault.configured || !Array.isArray(vault.accounts) || vault.accounts.length !== 2) {
      el.authView.hidden = true;
      el.setupWarning.hidden = false;
      el.securityState.innerHTML = "<i></i>需要初始化";
    }
  } catch {
    el.authView.hidden = true;
    el.setupWarning.hidden = false;
    el.securityState.innerHTML = "<i></i>配置缺失";
  }
}

el.togglePassword.addEventListener("click", () => {
  const visible = el.password.type === "text";
  el.password.type = visible ? "password" : "text";
  el.togglePassword.textContent = visible ? "显示" : "隐藏";
  el.password.focus();
});

el.form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const password = el.password.value;
  if (!password) return;
  if (!globalThis.crypto?.subtle) {
    el.loginMessage.textContent = "当前浏览器不支持安全加密，请升级浏览器。";
    return;
  }
  el.loginButton.disabled = true;
  el.loginButton.classList.add("loading");
  el.loginMessage.textContent = "";
  try {
    await unlockVault(password);
    el.password.value = "";
    el.authView.hidden = true;
    el.generatorView.hidden = false;
    el.securityState.classList.add("verified");
    el.securityState.innerHTML = "<i></i>身份已验证";
    el.generateButton.focus();
  } catch {
    signingKey = null;
    contentKey = null;
    el.loginMessage.textContent = "管理员密码错误，请重新输入。";
    el.password.select();
  } finally {
    el.loginButton.disabled = false;
    el.loginButton.classList.remove("loading");
  }
});

function randomId() {
  return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(12)));
}

function formatDate(value) {
  return new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
}

el.generateButton.addEventListener("click", async () => {
  if (!signingKey || !contentKey) return;
  el.generateButton.disabled = true;
  try {
    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + VALID_DAYS * 24 * 60 * 60 * 1000);
    const payload = {
      v: 1,
      contentKey,
      createdAt: createdAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
      tokenId: randomId()
    };
    const encodedPayload = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
    const signingInput = `AK1.${encodedPayload}`;
    const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signingKey, encoder.encode(signingInput));
    const token = `${signingInput}.${bytesToBase64Url(new Uint8Array(signature))}`;
    el.newKey.textContent = token;
    el.createdDate.textContent = formatDate(createdAt);
    el.expiresDate.textContent = formatDate(expiresAt);
    el.copyMessage.textContent = "";
    el.result.hidden = false;
    el.result.scrollIntoView({ behavior: "smooth", block: "center" });
  } catch {
    el.copyMessage.textContent = "生成失败，请退出后重新验证。";
  } finally {
    el.generateButton.disabled = false;
  }
});

async function copyText(value) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(value);
  const input = document.createElement("textarea");
  input.value = value; input.style.position = "fixed"; input.style.opacity = "0";
  document.body.append(input); input.select();
  const copied = document.execCommand("copy"); input.remove();
  if (!copied) throw new Error();
}

el.copyKey.addEventListener("click", async () => {
  try { await copyText(el.newKey.textContent); el.copyMessage.textContent = "访问密钥已复制。"; }
  catch { el.copyMessage.textContent = "复制失败，请手动选择上方密钥。"; }
});

el.logoutButton.addEventListener("click", () => {
  signingKey = null; contentKey = null;
  el.result.hidden = true; el.generatorView.hidden = true; el.authView.hidden = false;
  el.securityState.classList.remove("verified"); el.securityState.innerHTML = "<i></i>等待验证";
  el.password.focus();
});

initialize();
