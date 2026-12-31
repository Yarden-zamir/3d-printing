using namespace System.Windows.Automation
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Get-StudioProcess {
    $session = [Diagnostics.Process]::GetCurrentProcess().SessionId
    $apps = @(Get-Process -Name bambu-studio | Where-Object { $_.SessionId -eq $session })
    if ($apps.Count -ne 1 -or $apps[0].MainWindowHandle -eq [IntPtr]::Zero) { throw 'process' }
    return $apps[0]
}

function Assert-SignedStudio($app) {
    $publisher = $env:LAB_STUDIO_PUBLISHER
    if ([string]::IsNullOrWhiteSpace($publisher)) { throw 'signature' }
    # The Windows executable is a launcher; the UI is in the loaded DLL.
    $dll = @($app.Modules | Where-Object { $_.ModuleName -eq 'BambuStudio.dll' })
    if ($dll.Count -ne 1 -or [IO.Path]::GetFileName($app.Path) -ne 'bambu-studio.exe') { throw 'signature' }
    foreach ($path in @($app.Path, $dll[0].FileName)) {
        $sig = Get-AuthenticodeSignature -LiteralPath $path
        if ($sig.Status -ne 'Valid' -or ![string]::Equals($publisher, $sig.SignerCertificate.Subject)) {
            throw 'signature'
        }
    }
}

function Get-StudioWindows($app) {
    $filter = [PropertyCondition]::new([AutomationElement]::ProcessIdProperty, $app.Id)
    [AutomationElement]::RootElement.FindAll([TreeScope]::Children, $filter)
}

function Find-Controls($parent, $type, $scope = [TreeScope]::Children) {
    $parent.FindAll($scope, [PropertyCondition]::new([AutomationElement]::ControlTypeProperty, $type))
}

function Assert-Ready($element, $app) {
    $info = $element.Current
    if ($info.ProcessId -ne $app.Id -or !$info.IsEnabled -or $info.IsOffscreen) { throw 'unavailable' }
}

function Get-Field($cells, $label, $app) {
    $fields = @($cells | Where-Object {
        $header = $_.Current.LabeledBy
        $header -and $header.Current.ProcessId -eq $app.Id -and [string]::Equals($header.Current.Name, $label)
    })
    if ($fields.Count -ne 1) { throw 'binding' }
    Assert-Ready $fields[0] $app
    return $fields[0].Current.Name
}

function Get-StudioTarget($app, $request) {
    $windows = @(Get-StudioWindows $app)
    if ($windows.Count -ne 1) { throw 'window' }
    $window = $windows[0]
    Assert-Ready $window $app
    $info = $window.Current
    $state = $window.GetCurrentPattern([WindowPattern]::Pattern).Current
    if ($info.NativeWindowHandle -ne $app.MainWindowHandle.ToInt32() -or
        !$info.Name.EndsWith(' - BambuStudio', [StringComparison]::Ordinal) -or $state.IsModal -or
        $state.WindowInteractionState -ne [WindowInteractionState]::ReadyForUserInteraction -or
        $state.WindowVisualState -eq [WindowVisualState]::Minimized) { throw 'window' }

    # The Device page has a state-dependent toggle. Only a cloud task row
    # with independent, labelled fields and dedicated actions can qualify.
    $grids = @(Find-Controls $window ([ControlType]::DataGrid) ([TreeScope]::Descendants) |
        Where-Object { [string]::Equals($_.Current.Name, 'Task Sent') })
    if ($grids.Count -ne 1) { throw 'binding' }
    Assert-Ready $grids[0] $app
    $row = $null
    foreach ($item in (Find-Controls $grids[0] ([ControlType]::DataItem))) {
        $cells = @(Find-Controls $item ([ControlType]::Text))
        $id = Get-Field $cells 'subtask_id' $app
        if (![string]::Equals($id, $request.job)) { continue }
        Assert-Ready $item $app
        if ($row -or ![string]::Equals((Get-Field $cells 'Device Name' $app), $request.printer) -or
            ![string]::Equals((Get-Field $cells 'Task Name' $app), $request.title) -or
            ![string]::Equals((Get-Field $cells 'Task Status' $app), 'Printing')) { throw 'binding' }
        $row = $item
    }
    if (!$row) { throw 'binding' }

    $buttons = @(Find-Controls $row ([ControlType]::Button))
    $matching = @($buttons | Where-Object { [string]::Equals($_.Current.Name, $request.button) })
    $directions = @($buttons | Where-Object { @('Pause', 'Resume').Contains($_.Current.Name) })
    $stops = @($buttons | Where-Object { [string]::Equals($_.Current.Name, 'Stop') })
    if ($buttons.Count -ne 2 -or $directions.Count -ne 1 -or $stops.Count -ne 1 -or $matching.Count -ne 1) {
        throw 'control'
    }
    $button = $matching[0]
    Assert-Ready $button $app
    $toggle = $button.GetCurrentPropertyValue([AutomationElement]::IsTogglePatternAvailableProperty, $true)
    if (![object]::Equals($toggle, $false)) { throw 'control' }
    $action = $button.GetCurrentPattern([InvokePattern]::Pattern)
    if (!$action) { throw 'control' }
    $key = foreach ($element in @($window, $grids[0], $row, $button)) {
        $id = $element.GetRuntimeId()
        if (!$id) { throw 'changed' }
        $id -join '.'
    }
    return @{ Key = ($key -join '/') + '/' + $directions[0].Current.Name; Action = $action }
}

function Invoke-Studio($request) {
    try {
        if (!@('Pause', 'Resume', 'Stop').Contains($request.button) -or
            $request.job -isnot [string] -or $request.job -cnotmatch '\A[1-9][0-9]{0,18}\z') { return 'request' }
        foreach ($name in @($request.title, $request.printer)) {
            if ($name -isnot [string] -or [string]::IsNullOrWhiteSpace($name) -or $name.Trim() -cne $name -or
                $name -match '[\p{Cc}\u2026]|\.\.\.' -or $name -eq 'N/A') { return 'request' }
        }
        $app = Get-StudioProcess
        Assert-SignedStudio $app
        $first = Get-StudioTarget $app $request
        if ((Get-StudioProcess).Id -ne $app.Id) { return 'changed' }
        $last = Get-StudioTarget $app $request
        if ($app.HasExited -or $first.Key -ne $last.Key) { return 'changed' }
    } catch {
        $reason = $_.Exception.Message
        if (@('process', 'signature', 'window', 'binding', 'control', 'changed').Contains($reason)) { return $reason }
        return 'unavailable'
    }
    # From here on, even an exception may mean the command was dispatched.
    try {
        $last.Action.Invoke()
        return 'invoked'
    } catch { return 'unknown' }
}

try {
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
    [Console]::InputEncoding = [Text.UTF8Encoding]::new($false, $true)
    $request = [Console]::In.ReadToEnd() | ConvertFrom-Json
} catch {
    [Console]::WriteLine('unavailable')
    exit
}
[Console]::WriteLine((Invoke-Studio $request))
