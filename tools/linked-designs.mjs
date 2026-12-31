import { statusFor, isDrawing } from '../site/shared/core.js';

// A published design has one catalog card even when it appears on several plates.
// The card reuses the print's gallery, request key and discussion.
// Designs with their own 3D model already have a catalog card.
export function linkedDesigns(prints, sources, models = []) {
  const designs = [];
  for (const [id, source] of Object.entries(sources)) {
    if (!source.standalone || models.some((m) => m.id === id)) continue;
    const url = new URL(source.url);
    if (url.protocol !== 'https:' || url.username || url.password)
      throw Error('Expected a public HTTPS source for ' + id);
    const jobs = prints.filter((p) => Object.hasOwn(p.outcomes, id));
    if (!jobs.length) continue;
    const status = statusFor(id, jobs);
    const job = jobs.find((p) => p.outcomes[id] === status);
    for (const kind of ['photo', 'illustration']) {
      if (source[kind] !== undefined && source[kind] !== 'models/' + id + '.webp')
        throw Error('Invalid catalog ' + kind + ' for ' + id);
    }
    if (source.photo && source.illustration) throw Error('Choose one catalog picture for ' + id);
    const cover = job.media[0];
    const image = source.photo || source.illustration || cover?.poster || cover?.file;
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
      // The maker's own photo shows the published design, never our print.
      makerPhoto: Boolean(source.photo),
      drawingAlt: !source.photo && !source.illustration && isDrawing(cover) ? cover.caption : undefined,
      illustrated: !source.photo && Boolean(source.illustration || isDrawing(cover)),
    });
  }
  return designs;
}
