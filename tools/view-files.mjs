// The manual review and the release must agree on the complete set of images.
export function viewFiles(model) {
  return ['cover', 'card', 'spin', 'orbit', 'inspect'].flatMap((kind) => {
    const base = 'orbit/' + model.id + '-' + kind;
    return model.areas ? [base + '.webp', base + '-mask.webp'] : [base + '.webp'];
  });
}
