/** The striped bag of a balloon, as boxes. Shared by the station's model and the one that flies. */
export const balloonBoxes = (y = 0, k = 1) => {
  const B = [];
  for (let r = 0; r < 7; r++) {
    const a = ((r + 0.5) / 7) * Math.PI,
      w = Math.sin(a) * 0.95 * k,
      h = (1.9 * k) / 7,
      c = r % 2 ? '#efe9da' : '#b8432f';
    B.push([-w, y + r * h, -w * 0.62, w * 2, h, w * 1.24, c], [-w * 0.62, y + r * h, -w, w * 1.24, h + 0.004, w * 2, c]);
  }
  return B;
};
