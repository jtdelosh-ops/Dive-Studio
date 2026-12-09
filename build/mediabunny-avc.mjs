// SPDX-License-Identifier: MPL-2.0
// Adapt the pinned MPL-2.0 Mediabunny build at its shared encoder-candidate
// factory so capability checks and the actual encoder try identical profiles.
export function avcCandidates(options, candidates) {
  if (options.codec !== 'avc' || options.fullCodecString || options.alpha === 'keep') return candidates;
  const extra = [];
  for (const candidate of candidates) {
    const original = candidate.config.codec;
    if (!/^avc1\.6400[0-9a-f]{2}$/i.test(original)) continue;
    const level = Math.max(0x1e, parseInt(original.slice(-2), 16)).toString(16);
    for (const profile of ['4d00', '42e0', '4200']) {
      extra.push({ ...candidate, config: { ...candidate.config, codec: 'avc1.' + profile + level } });
    }
  }
  return candidates.concat(extra);
}

export function patchMediabunny(source) {
  // Unique tail of buildVideoEncoderConfigs in the upstream 1.66.5 ESM bundle.
  const upstream = 'b(n.length>0),n},Gs=i=>';
  if (source.split(upstream).length !== 2) throw Error('Review the AVC patch against the new Mediabunny version.');
  return source.replace(upstream, () => 'b(n.length>0),(' + avcCandidates.toString().replace(/\r\n/g, '\n') + ')(i,n)},Gs=i=>');
}
