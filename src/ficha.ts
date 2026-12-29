import { readFileSync } from 'node:fs';
import { z } from 'zod';

z.config(z.locales.es());

export const DIAS = [
  'lunes',
  'martes',
  'miercoles',
  'jueves',
  'viernes',
  'sabado',
  'domingo',
] as const;

const texto = z.string().trim().min(1, 'no puede estar vacío');
const hora = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'debe ser una hora como "09:30", de 00:00 a 23:59');

const horarioDelDia = z
  .array(z.strictObject({ abre: hora, cierra: hora }))
  .superRefine((tramos, ctx) => {
    tramos.forEach((tramo, i) => {
      if (tramo.cierra <= tramo.abre) {
        ctx.addIssue({ code: 'custom', path: [i, 'cierra'], message: 'debe ser posterior a abre' });
      }
      const anterior = tramos[i - 1];
      if (anterior && tramo.abre < anterior.cierra) {
        ctx.addIssue({
          code: 'custom',
          path: [i, 'abre'],
          message: 'se pisa con el tramo anterior o va antes que él',
        });
      }
    });
  });

function admite(crear: () => unknown): boolean {
  try {
    crear();
    return true;
  } catch {
    return false;
  }
}

const esquemaFicha = z.strictObject({
  nombre: texto,
  /** Qué es el negocio, con artículo: «un taller de bicicletas». */
  actividad: texto,
  presentacion: texto,
  /** A qué o a quién se aplican los servicios. Acompaña siempre a los precios. */
  soloPara: texto,
  direccion: z.strictObject({ calle: texto, codigoPostal: texto, localidad: texto }),
  contacto: z.strictObject({
    telefono: texto.regex(/^\+?[\d ]{6,20}$/, 'debe ser un teléfono, solo con números y espacios'),
    correo: z.email('debe ser un correo como hola@negocio.example'),
  }),
  zonaHoraria: z
    .string()
    .refine(
      (zona) => admite(() => new Intl.DateTimeFormat('es', { timeZone: zona })),
      'debe ser una zona horaria como "Europe/Madrid"',
    ),
  moneda: z
    .string()
    .refine(
      (moneda) => Intl.supportedValuesOf('currency').includes(moneda),
      'debe ser un código de moneda como "EUR"',
    ),
  horario: z.strictObject({
    lunes: horarioDelDia,
    martes: horarioDelDia,
    miercoles: horarioDelDia,
    jueves: horarioDelDia,
    viernes: horarioDelDia,
    sabado: horarioDelDia,
    domingo: horarioDelDia,
  }),
  diasCerrados: z.array(
    z.strictObject({
      fecha: z.iso.date('debe ser una fecha real como "2027-01-06"'),
      motivo: texto,
    }),
  ),
  servicios: z
    .array(
      z.strictObject({
        id: z
          .string()
          .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'solo minúsculas sin acentos, números y guiones'),
        nombre: texto,
        descripcion: texto,
        /** Otras palabras con las que se pide y que no están en el nombre: «teñir», para un tinte. */
        tambien: z.array(texto).default([]),
        precio: z.number().nonnegative(),
        duracionMinutos: z.int().positive(),
      }),
    )
    .min(1, 'debe haber al menos un servicio')
    .superRefine((servicios, ctx) => {
      servicios.forEach((servicio, i) => {
        if (servicios.findIndex((otro) => otro.id === servicio.id) !== i) {
          ctx.addIssue({
            code: 'custom',
            path: [i, 'id'],
            message: `"${servicio.id}" ya lo usa otro servicio`,
          });
        }
      });
    }),
  tono: z.strictObject({
    tratamiento: z.enum(['tú', 'usted']),
    saludo: texto,
    despedida: texto,
  }),
});

export type Ficha = z.infer<typeof esquemaFicha>;

/** Un problema que arregla quien arranca el programa: se enseña sin traza. */
export class ErrorDeUso extends Error {}

export function validarFicha(datos: unknown, origen = 'la ficha'): Ficha {
  const resultado = esquemaFicha.safeParse(datos);
  if (resultado.success) return resultado.data;
  const problemas = resultado.error.issues.map((problema) => {
    const campo = problema.path
      .map((parte) => (typeof parte === 'number' ? `[${parte}]` : `.${String(parte)}`))
      .join('')
      .replace(/^\./, '');
    const falta = problema.code === 'invalid_type' && problema.message.endsWith('indefinido');
    return `  - ${campo || 'ficha'}: ${falta ? 'falta este campo' : problema.message}`;
  });
  throw new ErrorDeUso(`Hay datos mal en ${origen}:\n${problemas.join('\n')}`);
}

export function leerFicha(ruta: string): Ficha {
  let contenido: string;
  try {
    contenido = readFileSync(ruta, 'utf8').replace(/^﻿/, '');
  } catch {
    throw new ErrorDeUso(`No se puede leer la ficha del negocio: ${ruta}`);
  }
  let datos: unknown;
  try {
    datos = JSON.parse(contenido);
  } catch (error) {
    throw new ErrorDeUso(`${ruta} no es un JSON válido: ${(error as Error).message}`);
  }
  return validarFicha(datos, ruta);
}
