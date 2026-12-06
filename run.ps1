$ErrorActionPreference = "Stop"
$projectRoot = $PSScriptRoot
$requirementsFile = Join-Path $projectRoot "backend\requirements.txt"
$venvPython = Join-Path $projectRoot ".venv\Scripts\python.exe"

if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
    throw "Python 3.10 or later is required. Install Python and add it to PATH."
}

$pythonVersionText = & python -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')"
if ($LASTEXITCODE -ne 0) {
    throw "Could not determine the installed Python version."
}

if ([version]$pythonVersionText -lt [version]"3.10") {
    throw "Python 3.10 or later is required. Found Python $pythonVersionText."
}

if (-not (Test-Path $venvPython)) {
    Write-Host "Creating the project virtual environment..."
    & python -m venv (Join-Path $projectRoot ".venv")
    if ($LASTEXITCODE -ne 0) {
        throw "Could not create the virtual environment."
    }
}

Write-Host "Installing project dependencies..."
& $venvPython -m pip install -r $requirementsFile
if ($LASTEXITCODE -ne 0) {
    throw "Dependency installation failed."
}

Write-Host "Starting SOL SEVEN at http://localhost:5000"
& $venvPython (Join-Path $projectRoot "backend\app.py")
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}
