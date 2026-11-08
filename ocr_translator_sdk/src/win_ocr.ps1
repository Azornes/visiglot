using namespace Windows.Storage
using namespace Windows.Graphics.Imaging

[CmdletBinding()]
Param(
    [Parameter(Mandatory=$true)]
    [string]$Path,
    [Parameter(Mandatory=$false)]
    [string]$Language = ""
)

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Foundation.IAsyncOperation`1, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.RandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]

$ocrEngine = $null
if ($Language -and $Language -ne "auto") {
    try {
        $langObj = [Windows.Globalization.Language]::new($Language)
        $ocrEngine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($langObj)
    } catch {}
}
if (-not $ocrEngine) {
    $ocrEngine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
}
if (-not $ocrEngine) {
    $ocrEngine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new("en-US"))
}

$getAwaiterBaseMethod = [WindowsRuntimeSystemExtensions].GetMember('GetAwaiter').Where({ $PSItem.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' }, 'First')[0]
Function Await($AsyncTask, $ResultType) {
    $getAwaiterBaseMethod.MakeGenericMethod($ResultType).Invoke($null, @($AsyncTask)).GetResult()
}

$resolvedPath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Path)
$storageFile = Await ([StorageFile]::GetFileFromPathAsync($resolvedPath)) ([StorageFile])
$fileStream = Await ($storageFile.OpenAsync([FileAccessMode]::Read)) ([Streams.IRandomAccessStream])
$bitmapDecoder = Await ([BitmapDecoder]::CreateAsync($fileStream)) ([BitmapDecoder])
$softwareBitmap = Await ($bitmapDecoder.GetSoftwareBitmapAsync()) ([SoftwareBitmap])

$result = Await ($ocrEngine.RecognizeAsync($softwareBitmap)) ([Windows.Media.Ocr.OcrResult])
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

if ($result -and $result.Text) {
    $linesData = @()
    foreach ($line in $result.Lines) {
        $wordsData = @()
        $minX = 999999
        $minY = 999999
        $maxX = 0
        $maxY = 0

        foreach ($word in $line.Words) {
            $r = $word.BoundingRect
            $wx = [int][Math]::Round($r.X)
            $wy = [int][Math]::Round($r.Y)
            $ww = [int][Math]::Round($r.Width)
            $wh = [int][Math]::Round($r.Height)

            if ($wx -lt $minX) { $minX = $wx }
            if ($wy -lt $minY) { $minY = $wy }
            if (($wx + $ww) -gt $maxX) { $maxX = $wx + $ww }
            if (($wy + $wh) -gt $maxY) { $maxY = $wy + $wh }

            $wordsData += [PSCustomObject]@{
                text = $word.Text
                x = $wx
                y = $wy
                width = $ww
                height = $wh
            }
        }

        if ($minX -eq 999999) { $minX = 0; $minY = 0; $maxX = 0; $maxY = 0 }

        $linesData += [PSCustomObject]@{
            text = $line.Text
            x = $minX
            y = $minY
            width = ($maxX - $minX)
            height = ($maxY - $minY)
            words = $wordsData
        }
    }

    $joinedLines = ($linesData | ForEach-Object { $_.text }) -join "`n"
    $outObj = [PSCustomObject]@{
        text = if ($joinedLines) { $joinedLines } else { $result.Text }
        lines = $linesData
    }

    Write-Output (ConvertTo-Json -InputObject $outObj -Depth 5 -Compress)
}
