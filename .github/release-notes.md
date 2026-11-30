## 安装

| 平台 | 文件 |
| --- | --- |
| Windows（x64） | `Todo-<version>-setup.exe` |
| macOS（Apple Silicon） | `Todo-<version>-arm64.dmg` |
| macOS（Intel） | `Todo-<version>-x64.dmg` |

安装包未做代码签名与公证：

- Windows 首次运行会出现 SmartScreen 提示，选择「更多信息 → 仍要运行」。
- macOS 首次打开会被 Gatekeeper 拦截，右键选择「打开」，或执行 `xattr -dr com.apple.quarantine /Applications/Todo.app` 后再打开。

## 版本号

`major.yyMM.build_id`：`yyMM` 是构建时的年月，`build_id` 是流水线运行序号。`0.` 开头的是 dev 分支的联调包，正式版从 `1.` 开始。

## 说明

这是预发布（pre-release），验证通过后会在仓库里转为正式版。
