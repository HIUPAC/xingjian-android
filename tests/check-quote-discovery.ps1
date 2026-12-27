# Read public server metadata only. Never registers clients or logs in.
[CmdletBinding()]
param([switch]$PublicMetadata)

$ErrorActionPreference = 'Stop'
if (-not $PublicMetadata) {
    Write-Host 'Pass -PublicMetadata to read the six public OAuth documents. There is no authenticated search in this check.'
    return
}
$base = 'https://openapi.tuniu.cn'
function Public-Json([string]$suffix) {
    Invoke-RestMethod -Uri ($base + '/.well-known/' + $suffix) -Method Get -Headers @{Accept='application/json'} -MaximumRedirection 0 -TimeoutSec 15
}
$oid = Public-Json 'openid-configuration'
if ($oid.issuer -ne $base -or $oid.registration_endpoint -ne "$base/oauth2/register" -or
    $oid.token_endpoint -ne "$base/oauth2/token" -or $oid.authorization_endpoint -ne "$base/oauth2/auth" -or
    'authorization_code' -notin $oid.grant_types_supported -or 'refresh_token' -notin $oid.grant_types_supported -or
    'offline_access' -notin $oid.scopes_supported -or 'capability:invoke' -notin $oid.scopes_supported -or
    'S256' -notin $oid.code_challenge_methods_supported -or 'none' -notin $oid.token_endpoint_auth_methods_supported) {
    throw 'Provider metadata changed. Recheck the public PKCE flow before delivery.'
}
Write-Host 'Tuniu: issuer, registration, authorization, token, public client with S256 and renewable grant support OK.'
foreach ($kind in 'train','flight','hotel','ticket','package-booking') {
    $path = "hybrid/mcp/$kind"
    $meta = Public-Json "oauth-protected-resource/$path"
    if ($meta.resource -ne "$base/$path" -or $base -notin $meta.authorization_servers -or
        'capability:invoke' -notin $meta.scopes_supported -or 'offline_access' -notin $meta.scopes_supported) {
        throw "Unexpected OAuth resource metadata for $kind"
    }
    Write-Host "$kind audience and scope OK."
}
Write-Host 'Discovery only: no token, account, inventory, booking or payment was requested.'
