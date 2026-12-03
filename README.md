[English](README.en.md)

# 100bcards 自动开包与图鉴助手

这是运行在 [100bcards.com](https://100bcards.com/) 的自动开包与图鉴搜索、排序助手。电脑可使用 Chrome / Edge 扩展，手机 Edge 可通过 Tampermonkey 运行用户脚本；两种方式共用同一份功能源码，无需粘贴 Console 脚本。

## 文件

- `extension/`：完整扩展，安装与使用见 [扩展说明](extension/README.md)。
- `extension/auto-open.js`：自动开包实现，由扩展自动加载。
- `extension/content.js`：图鉴搜索与排序实现，由扩展自动加载。
- `userscript/100bcards-helper.user.js`：包含全部功能和样式的单文件用户脚本，目标兼容 Tampermonkey / Violentmonkey，见 [手机安装说明](userscript/README.md)。
- `scripts/build-userscript.cjs`：从扩展源码生成用户脚本，无额外构建依赖。

## 电脑扩展安装

建议从 [GitHub 最新 Release](https://github.com/TriumphHu/100bcards-auto/releases/latest) 下载 `100bcards-auto-extension-v1.2.2.zip`。解压后，在 Chrome 的 `chrome://extensions/` 或 Edge 的 `edge://extensions/` 开启开发者模式，点击“加载已解压的扩展程序”，选择解压出来且里面直接包含 `manifest.json` 的文件夹。刷新游戏页面后即可使用。Release 压缩包只包含可加载的扩展文件；也可以在 Code → Download ZIP 下载整个源码仓库。

如果目前安装的是旧版扩展，先在扩展管理页移除旧扩展，再从新解压的文件夹加载；单击旧扩展的“重新加载”只会重新读取原文件夹，不会下载 GitHub 上的新版本。以后更新时，下载最新 Release 并解压到固定文件夹后，在扩展管理页重新加载该扩展，再刷新游戏页面。刷新也会结束之前的 Console 脚本，之后只运行扩展即可。游戏进度保存在网站数据中，移除扩展不会删除游戏存档。

## 手机 Edge 用户脚本

在手机 Edge 中安装 Tampermonkey，按其提示允许用户脚本执行，再打开 [用户脚本安装地址](https://raw.githubusercontent.com/TriumphHu/100bcards-auto/main/userscript/100bcards-helper.user.js) 确认安装。详细步骤及未弹出安装页时的处理见 [用户脚本说明](userscript/README.md)。

手机端开包面板默认折叠，轻点标题展开，拖动标题可移动面板；拖动范围限制在屏幕内。扩展版与用户脚本版只选一种运行，同一页面不要同时启用。

## 图鉴搜索与排序

进入“图鉴”，点击“读取全部卡片”。支持按完整名字或部分名字跨页搜索，按卡片总分、稀有度、年龄及体质、智力、幸福、名气、相貌、运气升降序排序，并保留原图鉴的收藏和稀有度筛选。

原图鉴只加载当前页，六项属性只在人物详情中显示，所以首次需要逐页读取。读取可取消；刷新页面或收录新卡后可重新读取。仅搜索当前浏览器已经收录的卡片。

## 自动开包

1. 打开自己的 `https://100bcards.com/` 游戏页面。
2. 展开“自动开包”面板（电脑右上角、手机默认右下角），填写可选名字，然后点击“开始”。
3. 需要中止时点击“停止”。

会领取免费卡包和等级宝箱、填写名字弹窗、处理升级提示。库存处理完后继续运行，每分钟检查市场，直到点击“停止”或遇到无法识别的页面状态。刷新页面后需要手动开始。

进入图鉴或奖杯会自动停止开包并折叠面板。读取图鉴会等待开包循环结束，读取期间不能启动开包；完成后可手动开始，扩展会返回主页继续。

## 运行边界

扩展只通过页面上的正常控件工作：市场领取、宝箱、选择卡包、“下一张”“下一包”和升级提示按钮。它不会购买卡包、调用未公开游戏接口或直接改写存档。页面需要保持活跃；浏览器最小化或后台节流可能暂停网页计时器。

遇到无法自动识别的弹窗会停止。控制面板填写的名字会提交给当前游戏页面中带文本输入框的卡包弹窗；留空时跳过这些卡包。

扩展只在 `100bcards.com` 注入，不上传卡片数据，也不直接读写游戏存档。游戏存档仍属于原来的浏览器配置。

## 验证

扩展回归测试使用 Playwright 和本机 Chrome，运行 `node --test`（需要环境中可以加载 `playwright` 模块）。覆盖图鉴搜索与排序、原生操作、自动开包、前世回忆包输入名字后的继续开包、升级弹窗打断等待后的恢复及两项功能互斥；Windows 上另用 Edge 验证解压加载。扩展本身无需 Node.js 或 Playwright。

修改扩展源码后运行 `node scripts/build-userscript.cjs` 更新用户脚本，使用 `node scripts/build-userscript.cjs --check` 检查生成文件是否同步。用户脚本另有触屏窄视口、拖动、重复注入和功能回归测试；这些是桌面 Chromium 的手机模拟，尚未完成实际安卓 Edge 与脚本管理器的真机验证。

## 许可

当前仓库未附加特定开源许可证，使用前请自行确认目标网站的规则。
