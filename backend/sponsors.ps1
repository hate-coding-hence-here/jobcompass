# The UK Home Office register of licensed sponsors (public data, updated by gov.uk):
# https://www.gov.uk/government/publications/register-of-licensed-sponsors-workers
# A licence means an employer CAN sponsor visas, not that a particular job will be sponsored.
#
# Matching is deliberately strict (same name after dropping "Ltd", "plc", "UK" ..., or the "trading as" name), because
# telling someone who needs a visa that the wrong company is licensed does harm. So "not found" can simply mean the
# employer is registered under another legal name; the app never says "does not sponsor".

# brand name used in the feeds -> legal name seen on the register (each checked by hand)
$script:LegalNames = @{
    'Adobe' = 'Adobe Systems Europe'; 'Airbnb' = 'Airbnb UK'; 'Asana' = 'Asana Software UK'; 'Aviva' = 'Aviva'; 'Barclays' = 'Barclays Bank UK'
    'Baxter' = 'Baxter Healthcare'; 'Boeing' = 'Boeing United Kingdom'; 'BP' = 'BP'; 'Chevron' = 'Chevron Energy'; 'Cigna' = 'Cigna European Services (UK)'
    'Coca-Cola Europacific Partners' = 'Coca-Cola Europacific Partners Holdings Great Britian'; 'Datadog' = 'Datadog Ireland'; 'Elastic' = 'Elasticsearch'
    'FedEx' = 'FedEx Express UK'; 'Flexport' = 'Flexport International'; 'Haleon' = 'Haleon UK Services'; 'Intercom' = 'Intercom Software UK'
    'Lendable' = 'Lendable Operations'; 'Maersk' = 'Maersk Logistics and Services UK'; 'Mars' = 'Mars Wrigley Confectionery UK'; 'Mastercard' = 'Mastercard UK Management Services'
    'Mondelez International' = 'Mondelez UK'; 'Monzo' = 'Monzo Bank'; 'Nike' = 'Nike Retail'; 'Ocado Group' = 'Ocado Retail'; 'Palantir' = 'Palantir Technologies UK'
    'Philips' = 'Philips Electronics UK'; 'PwC' = 'PricewaterhouseCoopers'; 'Red Bull' = 'Red Bull Company'; 'Salesforce' = 'Salesforce UK'; 'Shell' = 'Shell International'
    'Stripe' = 'Stripe Payments UK'; 'Teya' = 'Teya Services'; 'Wayve' = 'Wayve Technologies'; 'Wise' = 'Wise Payments'; 'Procter & Gamble' = 'Procter & Gamble'
    'Kraft Heinz' = 'H J Heinz'; 'Reckitt' = 'Reckitt Benckiser Group'; "L'Oreal" = "L'Oreal UK"; 'Marks & Spencer' = 'Marks and Spencer Group'; "Sainsbury's" = 'J Sainsbury'
    'Medtronic' = 'Medtronic'; 'MongoDB' = 'MongoDB UK'; 'NVIDIA' = 'NVIDIA'; 'OpenAI' = 'OpenAI UK'; 'Okta' = 'Okta UK'; 'Pinterest' = 'Pinterest UK'
    'Reddit' = 'Reddit UK'; 'Roblox' = 'Roblox UK'; 'Sodexo' = 'Sodexo UK'; 'Accor' = 'Accor UK'; 'Twilio' = 'Twilio UK'; 'Cloudflare' = 'Cloudflare'
    'H&M' = 'H & M Hennes & Mauritz UK'
    'Baringa' = 'Baringa Partners'; 'Elixirr' = 'Elixirr International'; 'Teneo' = 'Teneo Business Consulting'; 'Capco' = 'Capital Markets Company'
    'Mintel' = 'Mintel Group'; 'Charles River Associates' = 'CRA International'
}

function Get-SponsorKey([string]$Name) {
    if (-not $Name) { return '' }
    $plain = [string]::Join('', @($Name.Normalize([Text.NormalizationForm]::FormD).ToCharArray() | Where-Object { [Globalization.CharUnicodeInfo]::GetUnicodeCategory($_) -ne 'NonSpacingMark' }))
    # notes in brackets ("(UK)", "(Human Resources)") are not part of the name
    $t = $plain.ToLowerInvariant() -replace '\([^)]*\)', ' ' -replace '&', ' and ' -replace "['$([char]0x2019).]", '' -replace '[^a-z0-9]+', ' '
    $t = $t -replace '^\s*the\s+', ''
    # only endings that say what kind of company it is; "group" and "holdings" are kept because they tell firms apart
    $t = $t.Trim() -replace '(\s+(ltd|limited|plc|llp|llc|inc|uk))+$', ''
    return ($t -replace '\s+', ' ').Trim()
}

function Get-SponsorCsv {
    # downloads the current register; returns its path, or $null when it cannot be had
    param([string]$Folder)
    $path = Join-Path $Folder 'sponsor-register.csv'
    try {
        $page = Invoke-WebRequest 'https://www.gov.uk/government/publications/register-of-licensed-sponsors-workers' -UseBasicParsing -TimeoutSec 60
        $link = ($page.Links | Where-Object { $_.href -match '\.csv$' } | Select-Object -First 1).href
        if (-not $link) { throw 'no CSV link on the gov.uk page' }
        if ($link -notmatch '^https?://') { $link = "https://www.gov.uk$link" }
        New-Item -ItemType Directory -Force -Path $Folder | Out-Null
        Invoke-WebRequest $link -OutFile $path -UseBasicParsing -TimeoutSec 300
        if ([IO.File]::ReadAllLines($path).Count -lt 80000) { throw 'the download looks cut short' }
        return $path
    }
    catch { Write-Host "  sponsor register not available: $($_.Exception.Message)"; return $null }
}

function Get-SponsorIndex {
    param([string]$Csv)
    $set = New-Object 'System.Collections.Generic.HashSet[string]'
    if ($Csv -and (Test-Path $Csv)) {
        foreach ($row in (Import-Csv $Csv)) {
            $name = [string]$row.'Organisation Name'
            $key = Get-SponsorKey $name
            if ($key) { [void]$set.Add($key) }
            if ($name -match '(?i)\bt/a\b\s*(.+)$') { $trading = Get-SponsorKey $Matches[1]; if ($trading) { [void]$set.Add($trading) } }
        }
    }
    return , $set
}

function Test-Sponsor {
    param($Index, [string]$Name)
    $key = Get-SponsorKey $Name
    if (-not $key) { return $false }
    if ($Index.Contains($key)) { return $true }
    $legal = $script:LegalNames[$Name]
    return [bool]($legal -and $Index.Contains((Get-SponsorKey $legal)))
}
