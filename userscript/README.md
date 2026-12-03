# 100bcards 助手用户脚本

单个 `.user.js` 包含自动开包、图鉴搜索与排序，以及全部界面样式。它从 `extension/` 源码生成，目标兼容 Tampermonkey（篡改猴）和 Violentmonkey（暴力猴），不需要安装我们自己的浏览器扩展。

## 安装与更新

Tampermonkey 用户脚本是电脑和手机都推荐的安装方式。脚本带有更新地址，Tampermonkey 会检查新版；安装更新后刷新游戏页面即可运行新版本。

### 电脑 Chrome / Edge

1. 安装 [Chrome 版 Tampermonkey](https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo) 或 [Edge 版 Tampermonkey](https://microsoftedge.microsoft.com/addons/detail/tampermonkey/iikmkjmpaadaobahmlepeloendndfphd)。
2. 打开[助手脚本安装链接](https://raw.githubusercontent.com/TriumphHu/100bcards-auto/main/userscript/100bcards-helper.user.js)，在 Tampermonkey 安装页面确认。
3. 刷新 `https://100bcards.com/`，面板出现后即可使用。

### 安卓 Edge

1. 在手机 Edge 的扩展入口安装 **Tampermonkey 正式版**，可参考 [官方安卓版本说明](https://www.tampermonkey.net/faq.php?locale=en&q=Q406)。
2. 按 Tampermonkey 提示开启脚本执行所需的“允许用户脚本”或开发者模式设置，见 [官方 Edge Android 设置说明](https://www.tampermonkey.net/faq.php?locale=en&q=Q209)。这里是在普通 Edge 内调整设置，不需要换成 Canary。
3. 在同一手机 Edge 中打开 [安装 100bcards 助手](https://raw.githubusercontent.com/TriumphHu/100bcards-auto/main/userscript/100bcards-helper.user.js)，在管理器弹出的安装页确认安装。
4. 如果打开后只显示源码，在 Tampermonkey 中新建用户脚本，用这个文件的完整内容替换编辑器中的默认内容，保存并确认脚本已启用。
5. 刷新 `https://100bcards.com/`。页面右下角出现折叠的“自动开包”面板；轻点标题可展开，填写可选名字后手动点击“开始”。

更新已有脚本时，可等待 Tampermonkey 检查更新，或再次打开上面的安装地址；安装更新后刷新原来的游戏标签页，再手动开始。已有标签页中的旧脚本不会因为安装文件更新而自动替换。

已装 Violentmonkey 且能在该浏览器运行的用户，也可使用同一个脚本文件。Violentmonkey 官方提供 Edge 安装渠道，但本项目尚未确认它在普通安卓版 Edge 中的可安装性，手机 Edge 优先选 Tampermonkey。

## 手机操作

- 轻点“自动开包”标题展开或折叠面板；拖动标题移动面板，展开、折叠均可拖动。拖动结束不会触发折叠，位置限制在当前屏幕内，旋转屏幕后会重新约束位置。
- 位置仅保留在当前页面，刷新后回到右下角。手机输入框和按钮已加大，窄屏下图鉴控件允许换行。
- 进入图鉴或奖杯会停止开包并收起面板；点击“建立基础索引”后可跨页搜索、排序，选择属性排序时会自动补全六项属性。索引或补全期间不能启动开包，已完成的属性进度会保存在本地并可在刷新后继续。
- 自动开包需要页面保持活跃，切后台或锁屏不保证继续运行。游戏存档仍属于当前浏览器配置，安装脚本不会同步电脑进度。
- 电脑扩展版和用户脚本版只选一种运行；若切换，先停用原来的方式并刷新页面。

## 权限与兼容范围

- 只匹配 `https://100bcards.com/*`，使用 `@grant none`，不申请跨站请求、存档访问或其他管理器特权。
- 文件已内嵌样式与源码，没有 `@require`、外部脚本或样式依赖；更新地址指向本仓库同一个 `.user.js` 文件。
- 保留原有免费内容边界：不购买卡包，不调用未公开游戏接口，不直接修改存档或上传卡片数据。
- 已添加实际生成文件的自动化测试，包括触屏窄视口、面板拖动、名字输入、停止、图鉴扫描互斥、跨页搜索与排序。测试使用桌面 Chromium 的手机模拟，**尚未完成安卓 Edge + Tampermonkey / Violentmonkey 的真机验证**。

## 开发与同步

不要直接修改生成的 `100bcards-helper.user.js`。在仓库根目录修改 `extension/` 下的源码后运行：

```powershell
node scripts/build-userscript.cjs
node scripts/build-userscript.cjs --check
node --test
```

测试需要当前 Node.js 环境能加载 Playwright，并安装本机 Chrome；扩展加载测试在 Windows 上还会使用 Edge。生成脚本本身只使用 Node.js 内置模块。
