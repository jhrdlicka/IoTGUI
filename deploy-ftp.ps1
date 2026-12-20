# ============================================================
# FTP Deploy script for IoTGUI -> hrdlicky.eu
# Usage: .\deploy-ftp.ps1 -Password "vase-heslo"
# ============================================================
param(
	[string]$Password
)

# Ask interactively if not provided
if (-not $Password) {
	$securePassword = Read-Host "FTP heslo pro hrdlicky.eu" -AsSecureString
	$Password = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto(
		[System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
	)
}

$FtpHost     = "windows12.aspone.cz"
$FtpUser     = "hrdlicky.eu"
$FtpPassword = $Password
$RemotePath  = "/www.hrdlicky.eu"
$PublishDir  = "$PSScriptRoot\publish_output"

# --- Step 1: Publish ---
Write-Host ">>> Building publish output..." -ForegroundColor Cyan
dotnet publish "$PSScriptRoot\IoTGUI.csproj" -c Release -r win-x64 --self-contained true -o $PublishDir
if ($LASTEXITCODE -ne 0) { Write-Host "Build FAILED." -ForegroundColor Red; exit 1 }
Write-Host "Build OK." -ForegroundColor Green

# --- Step 2: Put App_Offline.htm ---
Write-Host ">>> Putting App_Offline.htm to stop the app..." -ForegroundColor Cyan
$offlineContent = "<html><body>Updating, please wait...</body></html>"
$offlineBytes   = [System.Text.Encoding]::UTF8.GetBytes($offlineContent)
$ftpUri = "ftp://${FtpHost}${RemotePath}/App_Offline.htm"
$req = [System.Net.FtpWebRequest]::Create($ftpUri)
$req.Method      = [System.Net.WebRequestMethods+Ftp]::UploadFile
$req.Credentials = New-Object System.Net.NetworkCredential($FtpUser, $FtpPassword)
$req.ContentLength = $offlineBytes.Length
$stream = $req.GetRequestStream()
$stream.Write($offlineBytes, 0, $offlineBytes.Length)
$stream.Close()
$req.GetResponse().Close()
Write-Host "App_Offline.htm uploaded. Waiting 30s for process to stop..." -ForegroundColor Yellow
Start-Sleep -Seconds 30

# --- Step 3: Upload all files via FTP ---
Write-Host ">>> Uploading files..." -ForegroundColor Cyan
$files = Get-ChildItem -Path $PublishDir -Recurse -File
$total = $files.Count
$i = 0
foreach ($file in $files) {
	$i++
	$relativePath = $file.FullName.Substring($PublishDir.Length).Replace("\", "/")
	$remoteFtpPath = "ftp://${FtpHost}${RemotePath}${relativePath}"

	# Create directory if needed
	$remoteDir = "ftp://${FtpHost}${RemotePath}" + ($relativePath.Substring(0, $relativePath.LastIndexOf("/")))
	try {
		$dirReq = [System.Net.FtpWebRequest]::Create($remoteDir)
		$dirReq.Method = [System.Net.WebRequestMethods+Ftp]::MakeDirectory
		$dirReq.Credentials = New-Object System.Net.NetworkCredential($FtpUser, $FtpPassword)
		$dirReq.GetResponse().Close()
	} catch { } # Directory already exists - ignore

	# Upload file
	$uploadReq = [System.Net.FtpWebRequest]::Create($remoteFtpPath)
	$uploadReq.Method      = [System.Net.WebRequestMethods+Ftp]::UploadFile
	$uploadReq.Credentials = New-Object System.Net.NetworkCredential($FtpUser, $FtpPassword)
	$fileBytes = [System.IO.File]::ReadAllBytes($file.FullName)
	$uploadReq.ContentLength = $fileBytes.Length
	$s = $uploadReq.GetRequestStream()
	$s.Write($fileBytes, 0, $fileBytes.Length)
	$s.Close()
	$uploadReq.GetResponse().Close()

	Write-Progress -Activity "Uploading" -Status "$i/$total  $relativePath" -PercentComplete (($i/$total)*100)
}
Write-Progress -Activity "Uploading" -Completed

# --- Step 4: Remove App_Offline.htm ---
Write-Host ">>> Removing App_Offline.htm..." -ForegroundColor Cyan
$delReq = [System.Net.FtpWebRequest]::Create("ftp://${FtpHost}${RemotePath}/App_Offline.htm")
$delReq.Method      = [System.Net.WebRequestMethods+Ftp]::DeleteFile
$delReq.Credentials = New-Object System.Net.NetworkCredential($FtpUser, $FtpPassword)
$delReq.GetResponse().Close()

Write-Host ">>> Deploy COMPLETE! https://hrdlicky.eu" -ForegroundColor Green
