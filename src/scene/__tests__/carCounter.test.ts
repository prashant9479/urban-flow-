import { describe, expect, it } from 'vitest';
import { countCars, THRESHOLD } from '../carCounter';
import { laneGeometry } from '../junctionCamera';

const WIDTH = 240;
const HEIGHT = 135;
const lanes = laneGeometry(WIDTH, HEIGHT);

const road = () => new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(64);

/** A picture of the road with a car shape painted at each [lane, metres before the junction] */
function picture(cars: [number, number][], colour = 220): Uint8ClampedArray {
  const image = road();
  for (const [lane, d] of cars) {
    const { runs } = lanes[lane].find((slot) => slot.d === d)!;
    for (let r = 0; r < runs.length; r += 2) image.fill(colour, runs[r] * 4, runs[r + 1] * 4);
  }
  return image;
}

const count = (image: Uint8ClampedArray) => countCars(image, road(), WIDTH, HEIGHT, lanes);

describe('countCars', () => {
  it('sees an empty road as empty', () => {
    const result = count(road());
    expect(result.counted).toBe(0);
    expect(result.mask).toHaveLength(WIDTH * HEIGHT);
    expect(result.mask.some((v) => v === 1)).toBe(false);
  });

  it('counts separate cars in one lane', () => {
    expect(count(picture([[0, 25]])).counted).toBe(1);
    expect(count(picture([[0, 25], [0, 60], [0, 95]])).counted).toBe(3);
  });

  it('counts two cars side by side in different lanes', () => {
    expect(count(picture([[0, 35], [1, 35]])).counted).toBe(2);
  });

  it('counts two queued cars whose shapes overlap in the picture', () => {
    expect(count(picture([[1, 23], [1, 34]])).counted).toBe(2);
  });

  // a real limit: in a long queue the far cars are almost wholly hidden by nearer ones
  // (here 3 spread cars cover all but 2 pixels of 4 queued ones), so it can count short
  it('counts a longer queue to within one car, never over', () => {
    const { counted } = count(picture([[1, 23], [1, 34], [1, 45], [1, 56]]));
    expect(counted).toBeGreaterThanOrEqual(3);
    expect(counted).toBeLessThanOrEqual(4);
  });

  it('does not count a car beyond the counted stretch', () => {
    expect(count(picture([[0, 125]])).counted).toBe(0);
  });

  it('ignores differences below the noise threshold', () => {
    const result = count(picture([[0, 25], [1, 50]], 64 + THRESHOLD));
    expect(result.counted).toBe(0);
    expect(result.mask.some((v) => v === 1)).toBe(false);
  });
});
