import { DIAS, type Ficha } from './ficha.ts';

export const DIA_MS = 24 * 60 * 60_000;

/** Una fecha y una hora de reloj, tal como se leen en el negocio: 2027-03-28 y 10:30. */
export type Momento = { fecha: string; hora: string };

/** Pasa de la hora del negocio a un instante y al revés, con los cambios de hora de su zona. */
export function crearReloj(zonaHoraria: string) {
  // sv-SE escribe 2027-03-28 10:30:00.
  const formato = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zonaHoraria,
    dateStyle: 'short',
    timeStyle: 'medium',
  });

  function enNegocio(instante: number): Momento {
    const [fecha = '', hora = ''] = formato.format(instante).split(' ');
    return { fecha, hora: hora.slice(0, 5) };
  }

  /** Lo que el reloj del negocio adelanta al universal en ese instante. */
  function adelanto(instante: number): number {
    return Date.parse(`${formato.format(instante).replace(' ', 'T')}Z`) - instante;
  }

  /**
   * Al atrasar el reloj una hora ocurre dos veces: vale la primera. Al adelantarlo hay una hora
   * que no ocurre: se devuelve el instante que le tocaría y `existe: false`.
   */
  function instanteDe({ fecha, hora }: Momento): { instante: number; existe: boolean } {
    const comoUniversal = Date.parse(`${fecha}T${hora}:00Z`);
    const antes = comoUniversal - adelanto(comoUniversal - DIA_MS);
    const despues = comoUniversal - adelanto(comoUniversal + DIA_MS);
    const reales = [antes, despues].filter((t) => t + adelanto(t) === comoUniversal);
    if (!reales.length) return { instante: antes, existe: false };
    return { instante: Math.min(...reales), existe: true };
  }

  return { enNegocio, instanteDe };
}

/** Horas a las que se abre ese día de la semana. Dos tramos pegados cuentan como uno. */
export function tramosDe(ficha: Ficha, fecha: string): { abre: string; cierra: string }[] {
  const dia = DIAS[(new Date(`${fecha}T00:00:00Z`).getUTCDay() + 6) % 7] ?? 'lunes';
  const tramos: { abre: string; cierra: string }[] = [];
  for (const tramo of ficha.horario[dia]) {
    const ultimo = tramos.at(-1);
    if (ultimo?.cierra === tramo.abre) ultimo.cierra = tramo.cierra;
    else tramos.push({ ...tramo });
  }
  return tramos;
}

export function aMinutos(hora: string): number {
  return Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3));
}

export function aHora(minutos: number): string {
  const dos = (numero: number) => String(numero).padStart(2, '0');
  return `${dos(Math.floor(minutos / 60))}:${dos(minutos % 60)}`;
}
