$Root = "C:\standly"
$Pnpm = (Get-Command pnpm).Source

nssm install StandlyApi $Pnpm "--filter @standly/server-api start"
nssm set StandlyApi AppDirectory $Root
nssm install StandlyWorker $Pnpm "--filter @standly/server-worker start"
nssm set StandlyWorker AppDirectory $Root
