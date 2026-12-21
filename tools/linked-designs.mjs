import { statusFor } from '../site/shared/core.js';

// A published design has one catalog card even when it appears on several plates.
// The card reuses the print's gallery, request key and discussion.
export function linkedDesigns(prints, sources) {
  const designs = [];
  for (const [id, source] of Object.entries(sources)) {
    if (!source.standalone) continue;
    const url = new URL(source.url);
    if (url.protocol !== 'https:' || url.username || url.password)
      throw Error('Expected a public HTTPS source for ' + id);
    const jobs = prints.filter((p) => Object.hasOwn(p.outcomes, id));
    if (!jobs.length) continue;
    const status = statusFor(id, jobs);
    const job = jobs.find((p) => p.outcomes[id] === status);
    if (source.illustration !== undefined && source.illustration !== 'models/' + id + '.webp')
      throw Error('Invalid catalog illustration for ' + id);
    const cover = job.media[0];
    const image = source.illustration || cover?.poster || cover?.file;
    designs.push({
      id,
      name: job.title,
      printId: job.id,
      status,
      device: source.device || 'Other',
      series: 'Published designs',
      variant: source.by,
      description: [source.title, url.hostname, job.summary, cover?.caption, job.material].join(' '),
      image,
      illustrated: Boolean(source.illustration || cover?.id === 'illustration'),
    });
  }
  return designs;
}
