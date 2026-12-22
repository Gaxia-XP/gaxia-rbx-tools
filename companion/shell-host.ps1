# Runs one shell command for companion/shell.mjs. The command comes on stdin, as UTF-8.
# Before it runs, this process puts itself in a job object that ends every process in it
# when its last handle closes. Only this process has a handle, so all the command started
# ends with it, however it ends. A thread ends the job when the companion is gone.
# The first line on stdout is for the companion: "ready", "elevated", "no folder" or
# "failed: <why>". Only after "ready" does the command run.
param([int]$CompanionPid, [string]$Folder)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$utf8 = New-Object System.Text.UTF8Encoding $false
try {
    [Console]::OutputEncoding = $utf8
    $OutputEncoding = $utf8
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    if ((New-Object Security.Principal.WindowsPrincipal $identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        [Console]::Out.WriteLine('elevated')
        exit 1
    }
    Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Threading;
public static class GaxiaShellJob {
    [StructLayout(LayoutKind.Sequential)]
    struct Basic { public long ProcessTime, JobTime; public uint Flags; public UIntPtr MinSet, MaxSet; public uint Processes; public UIntPtr Affinity; public uint Priority, Scheduling; }
    [StructLayout(LayoutKind.Sequential)]
    struct Extended { public Basic Basic; public ulong Io0, Io1, Io2, Io3, Io4, Io5; public UIntPtr ProcessMemory, JobMemory, PeakProcess, PeakJob; }
    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr security, string name);
    [DllImport("kernel32", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr job, int kind, ref Extended info, int size);
    [DllImport("kernel32", SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32", SetLastError = true)] static extern bool TerminateJobObject(IntPtr job, uint code);
    [DllImport("kernel32", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32", SetLastError = true)] static extern uint WaitForSingleObject(IntPtr handle, uint ms);
    [DllImport("kernel32")] static extern IntPtr GetCurrentProcess();
    public static void Enter(int companion) {
        IntPtr owner = OpenProcess(0x00100000, false, companion); // SYNCHRONIZE
        if (owner == IntPtr.Zero) throw new Win32Exception();
        IntPtr job = CreateJobObject(IntPtr.Zero, null);
        if (job == IntPtr.Zero) throw new Win32Exception();
        Extended info = new Extended();
        info.Basic.Flags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if (!SetInformationJobObject(job, 9, ref info, Marshal.SizeOf(typeof(Extended)))) throw new Win32Exception();
        if (!AssignProcessToJobObject(job, GetCurrentProcess())) throw new Win32Exception();
        Thread watch = new Thread(delegate() { WaitForSingleObject(owner, 0xFFFFFFFF); TerminateJobObject(job, 1); });
        watch.IsBackground = true;
        watch.Start();
    }
}
'@
    [GaxiaShellJob]::Enter($CompanionPid)
    # Not the folder this process starts in: Windows PowerShell can't start in one with [ or ].
    try {
        Set-Location -LiteralPath $Folder
        [Environment]::CurrentDirectory = $Folder
    } catch {
        [Console]::Out.WriteLine('no folder')
        exit 1
    }
    $reader = New-Object System.IO.StreamReader ([Console]::OpenStandardInput()), $utf8
    $gaxiaCommand = $reader.ReadToEnd()
    try { $Host.UI.RawUI.BufferSize = New-Object Management.Automation.Host.Size 200, 3000 } catch {}
    [Console]::Out.WriteLine('ready')
} catch {
    [Console]::Out.WriteLine('failed: ' + ($_.Exception.Message -replace '\s+', ' '))
    exit 1
}
Remove-Variable utf8, identity, reader, Folder, CompanionPid
$Error.Clear()
$ErrorActionPreference = 'Continue'
$global:LASTEXITCODE = 0
$global:GaxiaShellOk = $null
$gaxiaBlock = [scriptblock]::Create($gaxiaCommand + "`n`$global:GaxiaShellOk = `$?")
if ($null -eq $gaxiaBlock) { exit 1 } # it doesn't parse, and the error says why
& $gaxiaBlock | Out-Default # without it, the exit below drops a table that is still being laid out
if ($global:GaxiaShellOk) { exit 0 }
# A param block that got no value it needs: the call here failed and no line ran.
if ($null -eq $global:GaxiaShellOk -and $Error.Count -and $Error[0].Exception -is [Management.Automation.ParameterBindingException] -and $Error[0].InvocationInfo.ScriptName -eq $PSCommandPath) { exit 1 }
# Select-Object -First ends the program before it once it has enough, which leaves -1.
if ($global:LASTEXITCODE -eq -1) {
    $statements = $gaxiaBlock.Ast.EndBlock.Statements
    $cut = $statements[$statements.Count - 2].FindAll({
        param($node)
        $node -is [Management.Automation.Language.CommandAst] -and $node.GetCommandName() -in 'Select-Object', 'select' -and
            @($node.CommandElements | Where-Object { $_ -is [Management.Automation.Language.CommandParameterAst] -and 'First' -like ($_.ParameterName + '*') }).Count
    }, $true)
    if (@($cut).Count) { exit 0 }
}
# Text on a program's stderr counts as an error under 2>&1 or 2>$null, also when it succeeded.
if ($global:LASTEXITCODE -eq 0 -and $Error.Count -and $Error[0].FullyQualifiedErrorId -like 'NativeCommandError*') { exit 0 }
if ($global:LASTEXITCODE) { exit $global:LASTEXITCODE }
if ($null -eq $global:GaxiaShellOk) { exit 0 } # it returned early
exit 1
