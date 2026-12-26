/**
 * 🔴 原生包构建入口（2026-12-22 · iOS 第三次拒审 Guideline 2.3.10 整改）。
 *
 * ## 它解决什么问题
 *
 * 此前 `native:ios` 与 `native:android` 跑**同一个** `build:native`、写**同一个**
 * `dist/`、`cap sync` 再把同一份内容拷进两个原生工程。后果是 iOS 包里带着
 * 「Android 应用：当前版本不提供应用内购买…」「微信 OpenSDK for Android」
 * 「Android 的 SharedPreferences」「华为运动健康 / 小米运动健康 / OPPO 健康」
 * 以及硬编码的支付宝生产 AppID —— Apple 以 **Guideline 2.3.10**
 * （*"Revise the app's binary to remove Android references."*）拒审。
 *
 * 本脚本给构建注入 `D_BEE_TARGET_PLATFORM`，让 vite 的 `__TARGET_PLATFORM__`
 * 常量生效，terser 才能把安卓分支**连同字符串常量一起**折叠掉。
 *
 * ## 为什么不用 `.env.ios` / cross-env
 *
 *   · `.env.*` 被 `.gitignore:11` 忽略 → 换机器 / CI 读不到该键，会**静默**产出
 *     一个带安卓文案的「iOS 包」，构建 exit 0，没有任何报错。这正是
 *     `src/content/legal.ts:52-54` 记载过的同类事故（备案号只走 .env 的后果），
 *     不能再犯一次。平台是**发布决策**，必须随 Git 同步。
 *   · 仓库无 `cross-env` 依赖；`D_BEE_TARGET_PLATFORM=ios vite build` 这种
 *     前缀写法在 Windows cmd/PowerShell 下不成立（用户在 Windows 开发、
 *     在 Mac 出 iOS 包，两端都得能跑）。Node 包装脚本天然跨平台、零新依赖。
 *
 * ## 用法
 *
 *   node tools/build-native.mjs ios                 # iOS 正式包（native-release）
 *   node tools/build-native.mjs android             # Android 正式包
 *   node tools/build-native.mjs ios internal        # iOS 内测包（native-internal）
 *   node tools/build-native.mjs ios release sync    # 构建后顺带 cap sync ios
 *
 * 已串入 package.json 的 `build:native:ios` / `build:native:android` /
 * `native:ios` / `native:android`。**不要再直接调 `build:native`** 出原生包。
 *
 * ## 🔴 为什么 `cap sync` 也要带这个环境变量
 *
 * `capacitor.config.ts` 是 **Capacitor CLI 在 sync 时**读取的，不是 vite 构建时。
 * sync 会把解析后的配置写成 `ios/App/App/capacitor.config.json` **随 .ipa 分发**。
 * 当前那份文件里带着字面量 `"android"` 键 + `@dbee/alipay` + `@capgo/capacitor-wechat`
 * 两个 Android 专属插件名 —— 这正是 2.3.10 的第三层残留。
 * 故 sync 必须在同一环境变量下执行，配置才会按平台裁剪。
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const PLATFORM = (process.argv[2] ?? '').trim().toLowerCase()
const VARIANT = (process.argv[3] ?? 'release').trim().toLowerCase()
const ACTION = (process.argv[4] ?? 'build').trim().toLowerCase()

const VALID_PLATFORMS = ['ios', 'android']
const VALID_VARIANTS = ['release', 'internal']
const VALID_ACTIONS = ['build', 'sync']

if (!VALID_PLATFORMS.includes(PLATFORM)) {
  console.error(
    `❌ 用法：node tools/build-native.mjs <${VALID_PLATFORMS.join('|')}> [${VALID_VARIANTS.join('|')}] [${VALID_ACTIONS.join('|')}]\n` +
      `   收到平台参数：${JSON.stringify(process.argv[2])}\n` +
      `   🔴 平台必须显式指定：不指定 = 产出带安卓文案的通用包，iOS 提审必被 2.3.10 拒审。`,
  )
  process.exit(1)
}
if (!VALID_VARIANTS.includes(VARIANT)) {
  console.error(`❌ 变体只接受 ${VALID_VARIANTS.join(' / ')}，收到：${JSON.stringify(process.argv[3])}`)
  process.exit(1)
}
if (!VALID_ACTIONS.includes(ACTION)) {
  console.error(`❌ 动作只接受 ${VALID_ACTIONS.join(' / ')}，收到：${JSON.stringify(process.argv[4])}`)
  process.exit(1)
}

const MODE = VARIANT === 'internal' ? 'native-internal' : 'native-release'

/**
 * 串行执行命令。任一步非 0 退出立即中断并透传退出码——
 * 绝不在 vite 构建失败后继续跑 gen-legal-static（那会用上一次的旧 dist
 * 产出法律页，造成「构建失败但法律页看起来是新的」的假象）。
 */
function run(cmd, args, env) {
  return new Promise((resolve, reject) => {
    console.log(`\n$ ${cmd} ${args.join(' ')}`)
    console.log(`  D_BEE_TARGET_PLATFORM=${env.D_BEE_TARGET_PLATFORM}  mode=${MODE}`)
    const child = spawn(cmd, args, {
      cwd: ROOT,
      env,
      stdio: 'inherit',
      // 🔴 Windows 下 npm/npx 是 .cmd，必须走 shell；Mac 下 shell 也无害
      shell: process.platform === 'win32',
    })
    child.on('error', reject)
    child.on('exit', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`${cmd} 退出码 ${code}`))
    })
  })
}

const env = { ...process.env, D_BEE_TARGET_PLATFORM: PLATFORM }

/**
 * 🔴 `dist/` 的平台清单（2026-12-22 实测踩坑后新增）。
 *
 * ## 它堵的是哪个洞
 *
 * native 与 web **共用同一个 `dist/`**，而 `npm run build`（Web 口径）会静默覆盖它。
 * 当天实测序列：iOS 构建 → 双侧扫描 0 BLOCK → 为验证安卓零回归跑 `npm run build`
 * → `dist/` 已变成 Web 产物，**但目录里没有任何痕迹说明这一点**。此时若顺手执行
 * `cap sync ios`，就会把带全套安卓文案的 Web 产物拷进 iOS 工程 —— 构建 exit 0、
 * sync exit 0、没有任何报错，直接产出一个必被 2.3.10 拒审的包（已被拒三次）。
 *
 * 产物 grep 中文因 `\uXXXX` 转义会假阴性，靠肉眼/靠 grep 都发现不了。故写一份
 * **显式清单**：谁构建的、什么平台、什么时刻。sync 前校验清单与目标平台一致，
 * 不一致就**中断并说清楚该怎么办**，而不是静默拷错内容。
 *
 * 清单放 `dist/`（已被 .gitignore 忽略）而非仓库根：它描述的是产物状态，
 * 跟着产物一起生灭才对；放仓库根会变成需要人记得清理的第二份状态。
 */
const MANIFEST = path.join(ROOT, 'dist', '.build-manifest.json')

async function writeDistManifest() {
  const { writeFile } = await import('node:fs/promises')
  const manifest = {
    targetPlatform: PLATFORM,
    variant: VARIANT,
    mode: MODE,
    builtAt: new Date().toISOString(),
    note:
      'dist/ 与 web 构建共用目录，npm run build 会静默覆盖本目录并把 targetPlatform 变成 web。' +
      'cap sync 前必须校验本清单（tools/build-native.mjs 已自动校验）。',
  }
  await writeFile(MANIFEST, JSON.stringify(manifest, null, 2), 'utf8')
  console.log(`[build-native] 📋 dist 平台清单已写入：targetPlatform=${PLATFORM}`)
}

/** sync 前校验 dist 确实是本次要同步的平台产物，否则中断（绝不静默拷错内容）。 */
async function assertDistMatchesPlatform() {
  const { readFile } = await import('node:fs/promises')
  let found = null
  try {
    found = JSON.parse(await readFile(MANIFEST, 'utf8'))
  } catch {
    // 清单缺失（例如有人直接跑了 npm run build）→ 一律视为「不是本平台产物」
  }
  if (found?.targetPlatform === PLATFORM) return
  console.error(
    `\n💥 拒绝 cap sync ${PLATFORM}：dist/ 当前不是 ${PLATFORM} 产物。\n` +
      `   清单读到：${found ? `targetPlatform=${found.targetPlatform}（构建于 ${found.builtAt}）` : '（无清单 → 可能是 npm run build 的 Web 产物）'}\n` +
      `   🔴 若继续，会把带安卓文案的产物拷进 ${PLATFORM} 原生工程 —— iOS 侧即 Guideline 2.3.10 拒审（已因此被拒三次）。\n` +
      `   正确做法：node tools/build-native.mjs ${PLATFORM} ${VARIANT} sync   （构建与 sync 必须同一次执行）`,
  )
  process.exit(1)
}

console.log('='.repeat(72))
console.log(`🎯 构建 ${PLATFORM.toUpperCase()} ${VARIANT} 原生包`)
console.log(`   目标平台：${PLATFORM}（Android 专属文案与支付渠道将被 terser 折叠消除）`)
console.log('='.repeat(72))

try {
  // @dbee/shared 指向编译后的 dist；git pull 不会重跑 postinstall。
  await run('npm', ['--prefix', 'packages/shared', 'run', 'build'], env)
  await run('npx', ['vite', 'build', '--mode', MODE], env)
  // 🔴 法律静态页必须与主构建同平台：它用 vite SSR 加载 legal.ts，
  //    不传平台就会把 Android 段落写进 iOS 包的 legal/*.html（审核员 curl 即可读到）。
  await run('node', ['tools/gen-legal-static.mjs'], env)
  // 🔴 清单必须在 vite build 之后写：build 会清空 dist/，先写的清单会被删掉。
  await writeDistManifest()

  console.log('\n' + '='.repeat(72))
  console.log(`✅ ${PLATFORM} 包构建完成 → dist/`)

  if (ACTION === 'sync') {
    // 🔴 校验 dist 确实是本次构建的平台产物（防「npm run build 覆盖后误 sync」，
    //    该场景构建与 sync 都 exit 0，无任何报错，详见 writeDistManifest 的头注释）。
    await assertDistMatchesPlatform()
    // 🔴 必须带同一份 env：capacitor.config.ts 在 sync 时被 CLI 读取，
    //    缺 D_BEE_TARGET_PLATFORM 就会把 "android" 键与安卓专属插件写进
    //    ios/App/App/capacitor.config.json —— 该文件随 .ipa 分发，是 2.3.10 的第三层残留。
    await run('npx', ['cap', 'sync', PLATFORM], env)
    console.log(`\n✅ cap sync ${PLATFORM} 完成 → 原生工程副本已更新`)
  }

  console.log('\n' + '='.repeat(72))
  if (PLATFORM === 'ios') {
    console.log('🔴 iOS 提审前扫描：')
    console.log(`   1. node tools/check-ios-binary.mjs          # 扫 dist/ 零 Android 命中`)
    console.log(`   2. node tools/check-ios-binary.mjs ios      # 扫 ios/App/App/ 随包副本`)
    console.log('   3. 两次扫描都零命中，才可在 Mac 上 Archive 提审')
  } else {
    console.log('Android 提审：用 Gradle assembleRelease 输出 APK，核对 apk 包名、版本及签名指纹。')
    console.log('如随后需要出 iOS 包，先运行 npm run native:sync:ios 重新构建并同步。')
  }
  console.log('='.repeat(72))
} catch (e) {
  console.error(`\n💥 构建失败：${e?.message || e}`)
  process.exit(1)
}
