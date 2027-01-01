export type Motivo =
  | 'servicio_desconocido'
  | 'hora_pasada'
  | 'demasiado_lejos'
  | 'dia_cerrado'
  | 'fuera_de_horario'
  | 'hora_inexistente'
  | 'no_cabe'
  | 'hora_ocupada'
  | 'hora_no_ofrecida'
  | 'sin_huecos'
  | 'codigo_incorrecto'
  | 'demasiados_intentos'
  | 'cita_cancelada'
  | 'cita_pasada'
  | 'aviso_desconocido'
  | 'aviso_cambiado'
  | 'mensaje_abandonado';

/** Un «no» de la agenda. El mensaje se puede enseñar tal cual a quien pide la cita. */
export class Rechazo extends Error {
  motivo: Motivo;
  /** Segundos que faltan para poder volver a probar un código. */
  esperaSegundos?: number;
  constructor(motivo: Motivo, mensaje: string, esperaSegundos?: number) {
    super(mensaje);
    this.motivo = motivo;
    this.esperaSegundos = esperaSegundos;
  }
}
