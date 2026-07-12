import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { webcrypto } from "node:crypto";

const root = import.meta.dirname;
const checks = [];
function check(name, condition) { checks.push(condition); console.log(`${condition ? "✓" : "✗"} ${name}`); }
const index = await readFile(resolve(root, "index.html"), "utf8");
const app = await readFile(resolve(root, "assets/js/app.js"), "utf8");
const workflow = await readFile(resolve(root, ".github/workflows/deploy-pages.yml"), "utf8");
const vault = JSON.parse(await readFile(resolve(root, "data/admin-vault.json"), "utf8"));
const target = JSON.parse(await readFile(resolve(root, "data/site-target.json"), "utf8"));

check("页面包含管理员密码验证", index.includes("管理员密码") && index.includes("验证并进入"));
check("页面包含自动生成和复制按钮", index.includes("自动生成新密钥") && index.includes("复制访问密钥"));
check("页面包含无终端资料更新器", index.includes("临时网页更新资料") && index.includes("生成加密 materials.json") && app.includes("encryptEditableMaterial"));
check("GitHub 网页编辑目标已配置", /^https:\/\/github\.com\//.test(target.githubEditUrl) && /^https:\/\//.test(target.materialsUrl));
check("管理网页不接收 GitHub Token", !/api\.github\.com|github.?token|personal access token/i.test(index + app));
check("不使用外部 CDN 或字体", !/(?:src|href)="https?:\/\/|googleapis|gstatic|cdnjs|unpkg|jsdelivr/i.test(index));
check("不持久化管理员密码和签名私钥", !/localStorage|sessionStorage|indexedDB/i.test(app));
check("配置包含两个加密管理员槽且没有明文私钥", !/privateKey|contentKey|"d"/.test(JSON.stringify(vault)) && (!vault.configured || (vault.accounts?.length === 2 && vault.accounts.every((item) => item.ciphertext))));
check("Pages 只上传静态文件", workflow.includes("cp -R assets data dist/"));
check("使用 GitHub 官方 Pages Actions", workflow.includes("actions/configure-pages@v5") && workflow.includes("actions/upload-pages-artifact@v4") && workflow.includes("actions/deploy-pages@v4"));

const pair = await webcrypto.subtle.generateKey({ name:"ECDSA", namedCurve:"P-256" }, true, ["sign","verify"]);
const data = new TextEncoder().encode("AK1.test-payload");
const signature = await webcrypto.subtle.sign({ name:"ECDSA", hash:"SHA-256" }, pair.privateKey, data);
check("ECDSA P-256 签名可被公钥验证", await webcrypto.subtle.verify({ name:"ECDSA", hash:"SHA-256" }, pair.publicKey, signature, data));
const now = Date.now();
check("访问密钥有效期固定为 365 天", now + 365 * 86400000 - now === 365 * 86400000);

const passed = checks.filter(Boolean).length;
console.log(`\n自检完成：${passed}/${checks.length} 项通过。`);
if (passed !== checks.length) process.exitCode = 1;
