const sha256 = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const uint32 = (value) => Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
export const MAX_DFU_ZIP = 1024 * 1024;

export function approvedFirmwareCatalog(catalog, profileId) {
  if (catalog?.schema !== 1 || catalog.profileId !== profileId || !Array.isArray(catalog.releases))
    throw Error('韌體清單格式或裝置 Profile 不符');
  return catalog.releases.filter((release) => {
    if (
      release?.schema !== 1 ||
      release.status !== 'Deployment-ready' ||
      release.tested !== true ||
      release.profileId !== profileId ||
      typeof release.version !== 'string' ||
      !/^\d+\.\d+\.\d+$/.test(release.version) ||
      typeof release.boardRevision !== 'string' ||
      !release.boardRevision.trim() ||
      !/^[A-F0-9]{22}$/.test(release.configurationPrefix) ||
      !sha256(release.bootloaderSha256) ||
      !sha256(release.signerSha256) ||
      ![
        release.stockGattVersion,
        release.afeGattVersion,
        release.softDeviceFwid,
        release.hardwareVersion,
        release.applicationVersion,
        release.recoveryVersion,
      ].every(uint32) ||
      !Array.isArray(release.packages) ||
      release.packages.length !== 2
    )
      return false;
    const roles = new Set(release.packages.map((file) => file?.role));
    return (
      roles.has('application') &&
      roles.has('recovery') &&
      release.packages.every(
        (file) =>
          typeof file.name === 'string' &&
          /^[\w.-]+\.zip$/.test(file.name) &&
          sha256(file.sha256) &&
          Number.isInteger(file.bytes) &&
          file.bytes > 0 &&
          file.bytes <= MAX_DFU_ZIP,
      )
    );
  });
}

export function matchFirmwareFile(releases, sha, bytes) {
  for (const release of releases) {
    const file = release.packages.find((entry) => entry.sha256 === sha && entry.bytes === bytes);
    if (file) return { release, file };
  }
  return null;
}

export function experimentalFirmwareCatalog(catalog, profileId) {
  if (
    catalog?.schema !== 1 || catalog.status !== 'Experimental' || catalog.profileId !== profileId ||
    !/^[a-f0-9]{40}$/.test(catalog.upstreamRevision) || !Array.isArray(catalog.candidates)
  ) throw Error('研究套件清單格式或裝置 Profile 不符');
  return catalog.candidates.filter((file) =>
    ['upstream', 'lite'].includes(file?.variant) && /^[\w.-]+-EXPERIMENTAL\.zip$/.test(file.name) &&
    sha256(file.sha256) && uint32(file.bytes) && file.bytes > 0 && file.bytes <= MAX_DFU_ZIP &&
    file.packageType === 'application-only' && file.signature === 'ephemeral-p256-verified' &&
    uint32(file.appBytes) && Number.isInteger(file.appHeadroomBytes) &&
    (file.maxExistingAppBytesForDualBank === null || uint32(file.maxExistingAppBytesForDualBank)),
  );
}

export function firmwareGattMatch(release, file, { configuration, firmware, afe, dfu }) {
  if (
    !/^[A-F0-9]{26}$/.test(configuration) ||
    dfu !== 'without-bonds' ||
    !configuration.startsWith(release.configurationPrefix)
  )
    return false;
  return file.role === 'application'
    ? firmware === release.stockGattVersion && !afe
    : firmware === release.afeGattVersion && afe;
}
