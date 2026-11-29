<#
.SYNOPSIS
  The JobCompass backend. Reads public company career feeds (listed in sources.json) and writes plain JSON files the
  app downloads. No database, no server, no accounts, and no information about any user.

.USAGE
  .\collect.ps1                         # writes .\public
  .\collect.ps1 -Out C:\site -Only monzo,stripe   # chosen companies only (testing)

  Runs on Windows PowerShell 5.1 and on PowerShell 7 (GitHub Actions). Output:
    public\manifest.json     what is available: companies, countries, counts, time
    public\jobs\<CC>.json    jobs for one country (GB, US ...); REMOTE.json = remote roles; XX.json = place not recognised
#>
param(
    [string]$Out = (Join-Path $PSScriptRoot 'public'),
    [string[]]$Only,
    [int]$MaxAgeDays = 60,
    [int]$MaxPerCompany = 400,
    [string]$SponsorCsv      # a copy of the UK sponsor register; downloaded when not given
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }
$utf8 = New-Object System.Text.UTF8Encoding($false)
$userAgent = 'JobCompass collector (public career feeds)'
$dataDir = Join-Path (Split-Path $PSScriptRoot -Parent) (Join-Path 'app' (Join-Path 'www' 'data'))

. (Join-Path $PSScriptRoot 'sponsors.ps1')

# ---- shared dictionaries (the app uses the same two files) ------------------------------------------------------------
$geo = Get-Content (Join-Path $dataDir 'countries.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$skillFile = Get-Content (Join-Path $dataDir 'skills.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$opt = [Text.RegularExpressions.RegexOptions]'IgnoreCase, Compiled'
$skills = foreach ($s in $skillFile.skills) { [PSCustomObject]@{ Id = $s[0]; Rx = New-Object Text.RegularExpressions.Regex($s[2], $opt) } }

function New-TermList($Kind) {
    $list = foreach ($c in $geo.countries) { foreach ($t in $c.$Kind) { [PSCustomObject]@{ Term = $t; Code = $c.code; Rx = New-Object Text.RegularExpressions.Regex(('(?<![\p{L}])' + [regex]::Escape($t) + '(?![\p{L}])'), $opt) } } }
    return @($list | Sort-Object { $_.Term.Length } -Descending)
}
$nameTerms = New-TermList 'names'
$cityTerms = New-TermList 'cities'

function Find-Terms($Text, $Terms) {
    $found = @()
    foreach ($t in $Terms) {
        if ($t.Rx.IsMatch($Text)) { $found += $t.Code; $Text = $t.Rx.Replace($Text, ' ') }
    }
    return $found
}

$geoCache = @{}
function Get-CountryCodes([string]$Location) {
    if (-not $Location) { return @() }
    if ($geoCache.ContainsKey($Location)) { return $geoCache[$Location] }
    $codes = @()
    foreach ($place in ($Location -split '\s*[;|/+]\s*|\s+or\s+| - or ')) {
        if (-not $place.Trim()) { continue }
        $hit = @(Find-Terms $place $nameTerms)
        if ($hit.Count -eq 0 -and $place -match ',\s*([A-Za-z]{2})\b') {
            $abbr = $Matches[1].ToLower()
            if ($geo.caProvinces -contains $abbr) { $hit = @('CA') } elseif ($geo.usStates -contains $abbr) { $hit = @('US') }
        }
        if ($hit.Count -eq 0) { $hit = @(Find-Terms $place $cityTerms) }
        $codes += $hit
    }
    $result = @($codes | Select-Object -Unique)
    $geoCache[$Location] = $result
    return $result
}

# ---- text helpers ----------------------------------------------------------------------------------------------------
function ConvertTo-PlainText([string]$Html) {
    if (-not $Html) { return '' }
    $t = [Net.WebUtility]::HtmlDecode($Html)
    $t = $t -replace '(?is)<(script|style).*?</\1>', ' ' -replace '(?i)</(p|li|h\d|div)>|<br\s*/?>', '. ' -replace '<[^>]+>', ' '
    $t = [Net.WebUtility]::HtmlDecode($t)
    return ($t -replace '\s+', ' ' -replace '(\.\s*){2,}', '. ').Trim()
}

function Get-DateText($Value) {
    if ($null -eq $Value -or "$Value" -eq '') { return '' }
    if ($Value -is [datetime]) { return $Value.ToString('yyyy-MM-dd') }
    if ($Value -is [long] -or $Value -is [int]) { return ([datetime]'1970-01-01').AddMilliseconds([double]$Value).ToString('yyyy-MM-dd') }
    $d = [datetime]::MinValue
    if ([datetime]::TryParse([string]$Value, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::AdjustToUniversal, [ref]$d)) { return $d.ToString('yyyy-MM-dd') }
    return ''
}

function Get-PostedFromText([string]$Text) {
    # Workday says "Posted Today", "Posted 5 Days Ago", "Posted 30+ Days Ago"
    if ($Text -match '(?i)today') { return (Get-Date).ToString('yyyy-MM-dd') }
    if ($Text -match '(?i)yesterday') { return (Get-Date).AddDays(-1).ToString('yyyy-MM-dd') }
    if ($Text -match '([0-9]+)\+?\s+Days?') {$n = [int]$Matches[1]; if ($Text -match '\+') { $n++ }; return (Get-Date).AddDays(-$n).ToString('yyyy-MM-dd') }
    return ''
}

$fieldRx = New-Object Text.RegularExpressions.Regex('field[- ](based|sales|role|marketing)|door[- ]to[- ]door|on the road|territory (sales|manager)|driving licen[cs]e (is )?(required|essential)|travel (of )?([5-9]0|100)\s?%', $opt)
$yearsRx = New-Object Text.RegularExpressions.Regex('(?<![0-9])([0-9]{1,2})\s*(\+|plus)?\s*(?:-|to|\u2013)?\s*([0-9]{1,2})?\s*\+?\s*years?(?:\s+of)?[^.]{0,60}?experience', $opt)   # [0-9], not \d: \d also matches full-width digits that [int] cannot read
$languageRx = New-Object Text.RegularExpressions.Regex('(?:fluent|fluency|native|proficien(?:t|cy)|business[- ]level)\s+(?:in\s+|level\s+)?(french|german|spanish|italian|dutch|portuguese|arabic|mandarin|chinese|japanese|korean|polish|swedish|hebrew|turkish)|\b(french|german|spanish|italian|dutch|portuguese|arabic|mandarin|japanese|korean|polish|swedish|hebrew|turkish)[- ]speak(?:ing|er)', $opt)
$visaNoRx = New-Object Text.RegularExpressions.Regex('(unable|not able|cannot|can.t|do not|does not|will not|won.t)\s+(to\s+)?(offer|provide|support)\s+[^.]{0,30}(visa|sponsorship)|without (the need for )?(visa )?sponsorship|no visa sponsorship', $opt)
$visaYesRx = New-Object Text.RegularExpressions.Regex('visa sponsorship (is )?(available|offered|provided)|we (offer|provide|support)\s+[^.]{0,20}visa sponsorship|relocation and visa', $opt)

function New-Job {
    param([string]$Company, [string]$Title, [string]$Location, [string]$Url, [string]$Date, [string]$Description, [string]$Salary, [bool]$Remote, [string[]]$Countries)
    if (-not $Title -or -not $Url) { return $null }
    $Location = ($Location -replace '\s+', ' ').Trim()
    $cc = @($Countries | Where-Object { $_ })
    if ($cc.Count -eq 0) { $cc = @(Get-CountryCodes $Location) }
    $isRemote = $Remote -or ($Location -match '(?i)\bremote\b|work from home|\banywhere\b|distributed')
    $text = "$Title. $Description"
    $sk = @(foreach ($s in $skills) { if ($s.Rx.IsMatch($text)) { $s.Id } })
    $job = [ordered]@{ t = ($Title -replace '\s+', ' ').Trim(); c = $Company; l = $Location; cc = @($cc); r = [int]$isRemote; u = $Url; d = $Date; sk = @($sk) }
    if ($Salary) { $job.s = $Salary }
    if ($Description) {
        $m = $yearsRx.Match($Description); if ($m.Success -and [int]$m.Groups[1].Value -le 20) { $job.y = [int]$m.Groups[1].Value }
        if ($fieldRx.IsMatch($Description)) { $job.f = 1 }
        $langs = @($languageRx.Matches($Description) | ForEach-Object { if ($_.Groups[1].Success) { $_.Groups[1].Value.ToLower() } else { $_.Groups[2].Value.ToLower() } } | Select-Object -Unique)
        if ($langs.Count -gt 0) { $job.lg = @($langs) }
        if ($visaNoRx.IsMatch($Description)) { $job.v = 0 } elseif ($visaYesRx.IsMatch($Description)) { $job.v = 1 }
        $job.sn = if ($Description.Length -gt 420) { $Description.Substring(0, 420).Trim() + '...' } else { $Description }
    }
    if ($fieldRx.IsMatch($Title)) { $job.f = 1 }
    return $job
}

# ---- web -------------------------------------------------------------------------------------------------------------
function Get-Json([string]$Url, [string]$PostBody) {
    for ($try = 1; $try -le 3; $try++) {
        try {
            $p = @{ Uri = $Url; UseBasicParsing = $true; TimeoutSec = 60; Headers = @{ 'Accept' = 'application/json'; 'Referer' = 'https://github.com/' }; UserAgent = $userAgent }
            if ($PostBody) { $p.Method = 'Post'; $p.Body = $PostBody; $p.ContentType = 'application/json' }
            $r = Invoke-WebRequest @p
            # decode as UTF-8 ourselves: Windows PowerShell guesses the wrong character set for many JSON answers
            $text = [Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray())
            return $text | ConvertFrom-Json
        }
        catch {
            $code = 0; try { $code = [int]$_.Exception.Response.StatusCode } catch { }
            if ($try -eq 3 -or ($code -ge 400 -and $code -lt 500 -and $code -ne 429)) { throw }
            Start-Sleep -Seconds (3 * $try)
        }
    }
}

# ---- one reader per careers system ------------------------------------------------------------------------------------
function Read-Source($s) {
    $out = New-Object System.Collections.Generic.List[object]
    $slug = [uri]::EscapeDataString([string]$s.slug)
    switch ($s.ats) {
        'greenhouse' {
            $j = Get-Json "https://boards-api.greenhouse.io/v1/boards/$slug/jobs?content=true"
            foreach ($x in $j.jobs) {
                $date = Get-DateText $(if ($x.first_published) { $x.first_published } else { $x.updated_at })
                $loc = [string]$x.location.name
                # "Hybrid" / "In-Office" / "N/A" say how, not where: the office list has the place
                if ($loc -match '^(hybrid|in[- ]office|on[- ]?site|n/a|)$' -and $x.offices) { $loc = ((@($x.offices) | ForEach-Object { if ($_.location) { $_.location } else { $_.name } }) | Where-Object { $_ } | Select-Object -First 6) -join '; ' }
                $out.Add((New-Job -Company $s.name -Title $x.title -Location $loc -Url $x.absolute_url -Date $date -Description (ConvertTo-PlainText $x.content)))
            }
        }
        'lever' {
            $j = Get-Json "https://api.lever.co/v0/postings/$($slug)?mode=json"
            foreach ($x in $j) {
                $loc = if ($x.categories.allLocations) { ($x.categories.allLocations -join '; ') } else { [string]$x.categories.location }
                $out.Add((New-Job -Company $s.name -Title $x.text -Location $loc -Url $x.hostedUrl -Date (Get-DateText $x.createdAt) -Description (ConvertTo-PlainText "$($x.descriptionPlain) $($x.additionalPlain) $(($x.lists | ForEach-Object { $_.content }) -join ' ')") -Remote ($x.workplaceType -eq 'remote')))
            }
        }
        'ashby' {
            $j = Get-Json "https://api.ashbyhq.com/posting-api/job-board/$($slug)?includeCompensation=true"
            foreach ($x in $j.jobs) {
                if ($x.isListed -eq $false) { continue }
                $locs = @($x.location) + @($x.secondaryLocations | ForEach-Object { $_.location })
                $out.Add((New-Job -Company $s.name -Title $x.title -Location (($locs | Where-Object { $_ }) -join '; ') -Url $x.jobUrl -Date (Get-DateText $x.publishedAt) -Description (ConvertTo-PlainText $x.descriptionPlain) -Salary ([string]$x.compensation.compensationTierSummary) -Remote ([bool]$x.isRemote)))
            }
        }
        'workable' {
            $j = Get-Json "https://apply.workable.com/api/v1/widget/accounts/$($slug)?details=true"
            foreach ($x in $j.jobs) {
                $loc = (@($x.city, $x.country) | Where-Object { $_ }) -join ', '
                $out.Add((New-Job -Company $s.name -Title $x.title -Location $loc -Url $x.url -Date (Get-DateText $x.published_on) -Description (ConvertTo-PlainText $x.description) -Remote ([bool]$x.telecommuting)))
            }
        }
        'smartrecruiters' {
            for ($offset = 0; $offset -lt $MaxPerCompany; $offset += 100) {
                $j = Get-Json "https://api.smartrecruiters.com/v1/companies/$slug/postings?limit=100&offset=$offset"
                foreach ($x in $j.content) {
                    $loc = (@($x.location.city, $x.location.region, ([string]$x.location.country).ToUpper()) | Where-Object { $_ }) -join ', '
                    $iso = ([string]$x.location.country).ToUpper(); if ($iso -eq 'UK') { $iso = 'GB' }
                    $out.Add((New-Job -Company $s.name -Title $x.name -Location $loc -Url "https://jobs.smartrecruiters.com/$($s.slug)/$($x.id)" -Date (Get-DateText $x.releasedDate) -Remote ([bool]$x.location.remote) -Countries @($iso)))
                }
                if (@($j.content).Count -lt 100) { break }
            }
        }
        'workday' {
            $base = "https://$($s.slug).$($s.host).myworkdayjobs.com"
            $total = 0
            for ($offset = 0; $offset -lt 200; $offset += 20) {
                $j = Get-Json "$base/wday/cxs/$($s.slug)/$($s.site)/jobs" (@{ limit = 20; offset = $offset; searchText = ''; appliedFacets = @{} } | ConvertTo-Json -Compress)
                if ($offset -eq 0) { $total = [int]$j.total }
                foreach ($x in $j.jobPostings) {
                    if (-not $x.externalPath) { continue }
                    $loc = [string]$x.locationsText
                    # "3 Locations": the first one is in the job's address (/job/<place>/<title>)
                    if ($loc -match '^\d+\s+Locations?$' -and $x.externalPath -match '^/job/([^/]+)/') { $loc = ($Matches[1] -replace '-+', ' ').Trim() + " (+ more)" }
                    $out.Add((New-Job -Company $s.name -Title $x.title -Location $loc -Url "$base/en-US/$($s.site)$($x.externalPath)" -Date (Get-PostedFromText ([string]$x.postedOn))))
                }
                if (@($j.jobPostings).Count -lt 20 -or $offset + 20 -ge $total) { break }
            }
        }
        'teachingvacancies' {
            # England's official school jobs service; its data is published under the Open Government Licence
            $url = 'https://teaching-vacancies.service.gov.uk/api/v1/jobs.json'
            for ($page = 1; $url -and $page -le 100; $page++) {
                $j = Get-Json $url
                foreach ($x in $j.data) {
                    $a = @($x.jobLocation)[0].address
                    $loc = (@($a.addressLocality, $a.addressRegion, 'England') | Where-Object { $_ }) -join ', '
                    $pay = [string]$x.baseSalary.value.value; if ($pay.Length -gt 60) { $pay = '' }
                    $job = New-Job -Company ([string]$x.hiringOrganization.name) -Title $x.title -Location $loc -Url $x.url -Date (Get-DateText $x.datePosted) -Description (ConvertTo-PlainText $x.description) -Salary $pay -Countries @('GB')
                    # the school's own website, for its logo
                    if ($job -and [string]$x.hiringOrganization.sameAs -match '^https?://(?:www\.)?([a-z0-9.-]+\.[a-z]{2,})') { $job.dm = $Matches[1].ToLower() }
                    $out.Add($job)
                }
                $url = $j.links.next
            }
        }
        'jobtech' {
            # Sweden's Public Employment Service open data; newest first (the search stops at 2000 results)
            for ($offset = 0; $offset -lt 2000; $offset += 100) {
                $j = Get-Json "https://jobsearch.api.jobtechdev.se/search?limit=100&offset=$offset&sort=pubdate-desc"
                foreach ($x in $j.hits) {
                    $w = $x.workplace_address
                    $loc = (@($w.municipality, $w.region, 'Sweden') | Where-Object { $_ }) -join ', '
                    $job = New-Job -Company ([string]$x.employer.name) -Title $x.headline -Location $loc -Url $x.webpage_url -Date (Get-DateText $x.publication_date) -Description ([string]$x.description.text -replace '\s+', ' ') -Countries @('SE')
                    if ($job -and [string]$x.logo_url -like 'https://arbetsformedlingen.se/*') { $job.img = [string]$x.logo_url }
                    $out.Add($job)
                }
                if (@($j.hits).Count -lt 100) { break }
            }
        }
        default { throw "unknown careers system '$($s.ats)'" }
    }
    return @($out | Where-Object { $_ })
}

# ---- run -------------------------------------------------------------------------------------------------------------
$sources = (Get-Content (Join-Path $PSScriptRoot 'sources.json') -Raw -Encoding UTF8 | ConvertFrom-Json).sources
if ($Only) { $sources = @($sources | Where-Object { $Only -contains $_.slug }) }
$cutoff = (Get-Date).AddDays(-$MaxAgeDays).ToString('yyyy-MM-dd')
$all = New-Object System.Collections.Generic.List[object]
$seen = @{}
$companies = New-Object System.Collections.Generic.List[object]
$i = 0
foreach ($s in $sources) {
    $i++
    $status = 'ok'; $kept = 0
    try {
        $limit = if ($s.ats -eq 'teachingvacancies') { 7000 } elseif ($s.ats -eq 'jobtech') { 2000 } else { $MaxPerCompany }
        $jobs = @(Read-Source $s | Where-Object { -not $_.d -or $_.d -ge $cutoff } | Sort-Object { $_.d } -Descending | Select-Object -First $limit)
        foreach ($j in $jobs) { if (-not $seen.ContainsKey($j.u)) { $seen[$j.u] = $true; $all.Add($j); $kept++ } }
    }
    catch { $status = 'failed'; Write-Host "  failed: $($s.name) ($($s.ats)): $($_.Exception.Message)" }
    $companies.Add([ordered]@{ name = $s.name; ats = $s.ats; slug = $s.slug; host = $s.host; site = $s.site; jobs = $kept; status = $status })
    Write-Host ("[{0}/{1}] {2}: {3}" -f $i, @($sources).Count, $s.name, $(if ($status -eq 'ok') { "$kept jobs" } else { 'failed' }))
    Start-Sleep -Milliseconds 150
}

if ($all.Count -eq 0) { throw "No jobs were collected - keeping the previous files." }

# UK jobs: is the employer on the Home Office register of licensed visa sponsors?
if (-not $SponsorCsv) { $SponsorCsv = Get-SponsorCsv -Folder (Join-Path ([IO.Path]::GetTempPath()) 'jobcompass') }
$sponsorIndex = Get-SponsorIndex -Csv $SponsorCsv
if ($sponsorIndex.Count -gt 50000) {
    $known = @{}; $marked = 0
    foreach ($j in $all) {
        if (@($j.cc) -notcontains 'GB') { continue }
        $c = [string]$j.c
        if (-not $known.ContainsKey($c)) { $known[$c] = [int](Test-Sponsor -Index $sponsorIndex -Name $c) }
        $j.sp = $known[$c]; if ($known[$c]) { $marked++ }
    }
    Write-Host "UK sponsor register: $($sponsorIndex.Count) names; $marked UK jobs are at licensed sponsors"
}
else { Write-Host 'UK sponsor register not available; UK jobs are not marked this time' }

$shards = @{}
foreach ($j in $all) {
    $keys = @($j.cc)
    if ($keys.Count -eq 0 -and -not $j.r) { $keys = @('XX') }
    if ($j.r) { $keys += 'REMOTE' }
    foreach ($k in $keys) {
        if (-not $shards.ContainsKey($k)) { $shards[$k] = New-Object System.Collections.Generic.List[object] }
        $shards[$k].Add($j)
    }
}
$jobsDir = Join-Path $Out 'jobs'
New-Item -ItemType Directory -Force -Path $jobsDir | Out-Null
Get-ChildItem $jobsDir -Filter '*.json' -ErrorAction SilentlyContinue | Remove-Item -Force
$generated = (Get-Date).ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss'Z'")
$index = [ordered]@{}
foreach ($k in ($shards.Keys | Sort-Object)) {
    $body = ConvertTo-Json -InputObject ([ordered]@{ generated = $generated; jobs = $shards[$k].ToArray() }) -Depth 6 -Compress
    [IO.File]::WriteAllText((Join-Path $jobsDir "$k.json"), $body, $utf8)
    $index[$k] = $shards[$k].Count
}
$manifest = [ordered]@{ app = 'JobCompass'; format = 1; generated = $generated; total = $all.Count; countries = $index; companies = $companies.ToArray() }
[IO.File]::WriteAllText((Join-Path $Out 'manifest.json'), (ConvertTo-Json -InputObject $manifest -Depth 6 -Compress), $utf8)
[IO.File]::WriteAllText((Join-Path $Out 'index.html'), "<!doctype html><meta charset=utf-8><title>JobCompass data</title><p>JobCompass job data. Updated $generated. $($all.Count) jobs from $(@($companies | Where-Object { $_.status -eq 'ok' }).Count) companies. The app reads manifest.json.</p>", $utf8)
$failed = @($companies | Where-Object { $_.status -ne 'ok' }).Count
Write-Host "Done: $($all.Count) jobs, $(@($index.Keys).Count) country files, $failed source(s) failed. Output: $Out"
