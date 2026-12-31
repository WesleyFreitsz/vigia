import { BeamDirector } from './beam-director';

it('visita as casas consultadas, uma de cada vez, e volta à ronda', () => {
  const director = new BeamDirector();
  director.visit(2);
  director.visit(5);
  expect(director.aim(10)).toEqual({ plot: 2, alarm: false });
  expect(director.aim(11.5)).toEqual({ plot: 5, alarm: false });
  expect(director.aim(13)).toEqual({ plot: null, alarm: false });
});

it('para em cima da casa apagada e reveza quando são duas', () => {
  const director = new BeamDirector();
  director.visit(2);
  director.setDark([1, 4]);
  expect(director.aim(0)).toEqual({ plot: 1, alarm: true });
  expect(director.aim(4)).toEqual({ plot: 4, alarm: true });
  director.setDark([]);
  expect(director.aim(5)).toEqual({ plot: null, alarm: false });
});

it('a casa escolhida segura o facho mesmo com outra fora do ar', () => {
  const director = new BeamDirector();
  director.setDark([1]);
  director.focus(3);
  expect(director.aim(0)).toEqual({ plot: 3, alarm: false });
});
