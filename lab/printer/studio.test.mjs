import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { Writable } from 'node:stream';
import { win32 } from 'node:path';
import { studio } from './studio.mjs';

const task = { job: '423113', title: 'גוף ☆ "front"' };
const refused = { code: 'STUDIO_REFUSED' };

function fakeWindows(t) {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  const env = process.env;
  t.after(() => {
    Object.defineProperty(process, 'platform', platform);
    process.env = env;
  });
  Object.defineProperty(process, 'platform', { value: 'win32' });
  process.env = { SystemRoot: 'C:\\Windows', LAB_STUDIO_PUBLISHER: 'fixture' };
}

test('unsupported operations, unsafe bindings and missing publisher never start the helper', async t => {
  const run = t.mock.method(childProcess, 'execFile', () => assert.fail('unexpected process'));
  fakeWindows(t);
  for (const [action, value] of [['send'], ['upload'], ['start'], ['Pause'], ['resume', true],
    ['light', 'on'], ['light', 'off'], ...[1, 2, 3, 4].map(n => ['speed', n]), ['ams', 'retry']])
    await assert.rejects(studio(action, { ...task, value }), refused);
  for (const change of [{ job: '0' }, { job: 'job-412' }, { job: 412 }, { job: '' }, { title: '' },
    { title: 'N/A' }, { printer: 'Carl ' }, { title: 'Task…' }, { printer: null }, { title: 'a\nb' }])
    await assert.rejects(studio('pause', { ...task, ...change }), refused);
  delete process.env.LAB_STUDIO_PUBLISHER;
  await assert.rejects(studio('resume', task), refused);
  assert.equal(run.mock.callCount(), 0);
});

test('one request on stdin; an Invoke receipt is not printer confirmation; no retry or raw errors', async t => {
  fakeWindows(t);
  let result, input;
  const run = t.mock.method(childProcess, 'execFile', (file, args, options, done) => {
    assert.ok(file.endsWith('\\powershell.exe') && options.windowsHide && options.timeout > 0);
    assert.ok(!args.includes('-Command') && !args.join(' ').includes(task.title));
    return { stdin: new Writable({ write(bytes, _, cb) {
      input = JSON.parse(bytes);
      cb();
      done(result instanceof Error ? result : null, result, 'private');
    } }) };
  });
  result = 'invoked\r\n';
  assert.deepEqual(await studio('stop', task), { invoked: true });
  assert.deepEqual(input, { button: 'Stop', printer: 'Carl', ...task });
  result = 'binding';
  await assert.rejects(studio('pause', task), refused);
  for (result of ['unknown', 'invoked\nprivate', new Error('private timeout')]) {
    await assert.rejects(studio('resume', task), e => e.code === 'STUDIO_UNKNOWN' && !e.message.includes('private'));
  }
  assert.equal(run.mock.callCount(), 5);
});

// Import functions only. The real entry point and desktop lookup are never
// evaluated. All process, signature and UI calls are in-memory doubles.
test('Windows selector and dispatch against synthetic UI Automation trees', { skip: process.platform !== 'win32' }, () => {
  const harness = String.raw`
using namespace System.Windows.Automation
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$errors = $null
$ast = [Management.Automation.Language.Parser]::ParseFile((Resolve-Path ./studio.ps1), [ref]$null, [ref]$errors)
if ($errors.Count) { throw 'PowerShell syntax error' }
$functions = $ast.EndBlock.Statements | Where-Object {
    $_ -is [Management.Automation.Language.FunctionDefinitionAst] -and $_.Name -ne 'Get-StudioWindows'
}
. ([scriptblock]::Create("using namespace System.Windows.Automation" + [Environment]::NewLine +
    ($functions.Extent.Text -join [Environment]::NewLine)))
$env:LAB_STUDIO_PUBLISHER = 'Test publisher'
function Get-Process { param($Name) $apps }
function Get-AuthenticodeSignature { param($LiteralPath) $signatures[[IO.Path]::GetExtension($LiteralPath)] }
function Get-StudioWindows { param($app)
    $script:reads++
    if ($script:reads -eq 2) { & $change }
    $windows
}
function Node($type, $name, $number, $header = '') {
    $info = @{ ProcessId = 55; IsEnabled = $true; IsOffscreen = $false; Name = $name; NativeWindowHandle = 42
        LabeledBy = @{ Current = @{ Name = $header; ProcessId = 55 } } }
    $node = [pscustomobject]@{ Current = $info; Number = $number; Kind = [ControlType]::$type.Id
        Children = @(); Toggle = $false; Invokable = $true }
    $node | Add-Member ScriptMethod FindAll { param($scope, $condition)
        $this.Children | Where-Object { $_.Kind -eq $condition.Value }
    }
    $node | Add-Member ScriptMethod GetRuntimeId { @(42, $this.Number) }
    $node | Add-Member ScriptMethod GetCurrentPropertyValue { param($prop) $this.Toggle }
    $node | Add-Member ScriptMethod GetCurrentPattern { param($pattern)
        if ($pattern -eq [WindowPattern]::Pattern) { return @{ Current = $state } }
        if (!$this.Invokable -or $pattern -ne [InvokePattern]::Pattern) { throw 'no Invoke' }
        return $this
    }
    $node | Add-Member ScriptMethod Invoke {
        $script:calls += $this.Number
        if ($lost) { throw 'private provider fault' }
    }
    return $node
}
function Case($test, $expected, $setup, $change = {}) {
    $script:reads = 0; $script:calls = @(); $lost = $false
    $request = @{ button = 'Pause'; title = 'Top'; printer = 'Carl'; job = '412' }
    $app = @{ SessionId = [Diagnostics.Process]::GetCurrentProcess().SessionId; Id = 55; HasExited = $false
        Path = 'C:\fixture\bambu-studio.exe'; MainWindowHandle = [IntPtr]42
        Modules = @(@{ ModuleName = 'BambuStudio.dll'; FileName = 'C:\fixture\BambuStudio.dll' }) }
    $apps = @($app)
    $signatures = @{}
    foreach ($ext in @('.exe', '.dll')) {
        $signatures[$ext] = @{ Status = 'Valid'; SignerCertificate = @{ Subject = 'Test publisher' } }
    }
    $state = @{ IsModal = $false; WindowInteractionState = [WindowInteractionState]::ReadyForUserInteraction
        WindowVisualState = [WindowVisualState]::Normal }
    $win = Node Window 'Other project - BambuStudio' 1
    $windows = @($win)
    $grid = Node DataGrid 'Task Sent' 2
    $row = Node DataItem '' 3
    $job = Node Text '412' 4 'subtask_id'
    $title = Node Text 'Top' 5 'Task Name'
    $device = Node Text 'Carl' 6 'Device Name'
    $status = Node Text 'Printing' 7 'Task Status'
    $direction = Node Button 'Pause' 8
    $stop = Node Button 'Stop' 9
    $row.Children = @($job, $title, $device, $status, $direction, $stop)
    $grid.Children = @($row)
    $win.Children = @($grid, (Node Button 'Stop' 10)) # bulk action outside the row
    . $setup
    $actual = Invoke-Studio $request
    $effects = $script:calls -join ','
    if ("$actual/$effects" -ne $expected) { throw "$test expected $expected got $actual/$effects" }
}
Case pause invoked/8 {}
Case resume invoked/8 { $request.button = 'Resume'; $direction.Current.Name = 'Resume' }
Case stop invoked/9 { $request.button = 'Stop' }
Case repeatedTitle invoked/8 {
    $old = Node DataItem '' 12
    $old.Children = @((Node Text '411' 13 'subtask_id'), $title, $device, $status, (Node Button 'Pause' 14), $stop)
    $grid.Children = @($old, $row)
}
Case notAllowed request/ { $request.button = 'Send' }
Case duplicateProcess process/ { $apps += $app }
Case invalidSigner signature/ { $signatures['.exe'].SignerCertificate.Subject += ' other' }
Case invalidDll signature/ { $signatures['.dll'].Status = 'NotSigned' }
Case dialog window/ { $windows += $win }
Case modal window/ { $state.IsModal = $true }
Case otherPanel binding/ { $grid.Current.Name = 'Status' }
Case ownerDrawn binding/ { $row.Children = @($direction, $stop) }
Case duplicateRow binding/ { $grid.Children += $row }
Case wrongJob binding/ { $job.Current.Name = '413' }
Case profileNotSubtask binding/ { $job.Current.LabeledBy.Current.Name = 'profile_id' }
Case conflictingTitle binding/ { $row.Children += (Node Text 'Other' 11 'Task Name') }
Case differentTitle binding/ { $title.Current.Name = 'top' }
Case differentPrinter binding/ { $device.Current.Name = 'Carl 2' }
Case finished binding/ { $status.Current.Name = 'Printing Finish' }
Case duplicate control/ { $row.Children += $direction }
Case toggle control/ { $direction.Toggle = $true }
Case unclearToggle control/ { $direction.Toggle = $null }
Case inverted control/ { $request.button = 'Resume' }
Case disabled unavailable/ { $direction.Current.IsEnabled = $false }
Case otherProcess unavailable/ { $direction.Current.ProcessId = 56 }
Case offscreen unavailable/ { $row.Current.IsOffscreen = $true }
Case noInvoke unavailable/ { $direction.Invokable = $false }
Case replacement changed/ {} { $direction.Number++ }
Case reassigned binding/ {} { $job.Current.Name = '414' }
Case directionFlipped control/ {} { $direction.Current.Name = 'Resume' }
Case exited changed/ {} { $app.HasExited = $true }
Case lostReply unknown/8 { $lost = $true }
'ok'
`;
  const result = childProcess.spawnSync(win32.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Mta', '-Command', harness],
    { cwd: import.meta.dirname, windowsHide: true, timeout: 15000, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'ok');
});
