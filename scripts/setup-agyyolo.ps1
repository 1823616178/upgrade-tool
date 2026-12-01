#requires -Version 5.1
param(
    [switch]$Remove
)

<#
.SYNOPSIS
    配置或撤销 agyyolo PowerShell Profile 函数。
.DESCRIPTION
    安装会将 agy --dangerously-skip-permissions 写入当前用户的 PowerShell Profile，
    每次安装都要求输入 YES 明确确认；撤销使用 -Remove，并要求输入 REMOVE。
    只移除本工具标记的代码块或完全匹配的旧版函数定义。
#>

. (Join-Path $PSScriptRoot 'yolo-profile-common.ps1')

$code = Invoke-YoloProfileSetup `
    -FunctionName 'agyyolo' `
    -CommandName 'agy' `
    -CommandLine 'agy --dangerously-skip-permissions' `
    -MissingCommandMessage '未检测到 agy 命令；请先安装 agy 并配置 PATH。未修改任何 Profile。' `
    -Remove:$Remove

exit $code
