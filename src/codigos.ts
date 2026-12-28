import { createHash, randomInt } from 'node:crypto';
import { Rechazo } from './rechazo.ts';

/** Sin las letras y números que se confunden al leerlos o dictarlos: 0 y O, 1, I y L, U y V. */
const LETRAS = '23456789ABCDEFGHJKMNPQRSTWXYZ';
const LARGO = 10;

type Limite = { maximo: number; duranteMs: number };
/** Códigos equivocados que se admiten antes de dejar de mirar ninguno durante un rato. */
const POR_CONVERSACION: Limite = { maximo: 5, duranteMs: 15 * 60_000 };
/** Quien prueba al azar puede abrir mil conversaciones: este límite las suma todas. */
const ENTRE_TODAS: Limite = { maximo: 30, duranteMs: 60_000 };

/** Diez letras al azar son unos 48 bits: unos 400 billones de códigos. */
export function crearCodigo(): string {
  const letras = Array.from({ length: LARGO }, () => LETRAS[randomInt(LETRAS.length)]).join('');
  return `${letras.slice(0, 5)}-${letras.slice(5)}`;
}

/** Da igual cómo se escriba el código: en minúsculas, con espacios o sin guion. */
export function huellaDe(codigo: string): string {
  const limpio = codigo.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return createHash('sha256').update(limpio).digest('hex');
}

/**
 * Cuenta los códigos equivocados. Pasado el límite no se mira ninguno, tampoco los buenos:
 * si los buenos entraran, quien prueba al azar seguiría sabiendo cuándo acierta.
 */
export function crearFreno(ahora: () => number) {
  const porConversacion = new Map<string, number[]>();
  let entreTodas: number[] = [];

  const recientes = (fallos: number[], { duranteMs }: Limite) =>
    fallos.filter((cuando) => cuando > ahora() - duranteMs);

  function exigirMargen(fallos: number[], limite: Limite): void {
    const contados = recientes(fallos, limite);
    const primero = contados[0];
    if (primero === undefined || contados.length < limite.maximo) return;
    const segundos = Math.ceil((primero + limite.duranteMs - ahora()) / 1000);
    const minutos = Math.ceil(segundos / 60);
    throw new Rechazo(
      'demasiados_intentos',
      `Demasiados códigos equivocados. Se puede volver a probar en ${minutos === 1 ? 'un minuto' : `${minutos} minutos`}.`,
      segundos,
    );
  }

  return {
    comprobar(conversacion: string): void {
      exigirMargen(porConversacion.get(conversacion) ?? [], POR_CONVERSACION);
      exigirMargen(entreTodas, ENTRE_TODAS);
    },
    apuntarFallo(conversacion: string): void {
      entreTodas = [...recientes(entreTodas, ENTRE_TODAS), ahora()];
      porConversacion.set(conversacion, [...(porConversacion.get(conversacion) ?? []), ahora()]);
      for (const [una, fallos] of porConversacion) {
        const vigentes = recientes(fallos, POR_CONVERSACION);
        if (vigentes.length) porConversacion.set(una, vigentes);
        else porConversacion.delete(una);
      }
    },
  };
}
