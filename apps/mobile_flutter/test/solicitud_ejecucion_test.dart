import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/tickets/solicitud_ejecucion.dart';

void main() {
  group('exigeDetalle', () {
    test('CON_FALLA y OMITIDO exigen detalle; APLICADO y PENDIENTE no', () {
      expect(exigeDetalle('CON_FALLA'), isTrue);
      expect(exigeDetalle('OMITIDO'), isTrue);
      expect(exigeDetalle('APLICADO'), isFalse);
      expect(exigeDetalle('PENDIENTE'), isFalse);
    });
  });

  group('puedeEjecutarSolicitud', () {
    test('solo el soporte asignado puede ejecutar', () {
      expect(
        puedeEjecutarSolicitud(userId: 'u1', userRol: 'SOPORTE_TECNICO', asignadoAId: 'u1'),
        isTrue,
      );
    });
    test('el admin no puede ejecutar aunque esté "asignado"', () {
      expect(
        puedeEjecutarSolicitud(userId: 'u1', userRol: 'ADMIN', asignadoAId: 'u1'),
        isFalse,
      );
    });
    test('el soporte asignado a otro ticket no puede ejecutar este', () {
      expect(
        puedeEjecutarSolicitud(userId: 'u1', userRol: 'SOPORTE_TECNICO', asignadoAId: 'u2'),
        isFalse,
      );
    });
    test('sin usuario no se puede ejecutar', () {
      expect(
        puedeEjecutarSolicitud(userId: null, userRol: 'SOPORTE_TECNICO', asignadoAId: null),
        isFalse,
      );
    });
  });

  group('puedeCerrarSolicitud', () {
    test('el admin siempre puede cerrar', () {
      expect(
        puedeCerrarSolicitud(userId: 'admin1', userRol: 'ADMIN', asignadoAId: 'u1'),
        isTrue,
      );
    });
    test('el soporte asignado puede cerrar', () {
      expect(
        puedeCerrarSolicitud(userId: 'u1', userRol: 'SOPORTE_TECNICO', asignadoAId: 'u1'),
        isTrue,
      );
    });
    test('el soporte no asignado no puede cerrar', () {
      expect(
        puedeCerrarSolicitud(userId: 'u1', userRol: 'SOPORTE_TECNICO', asignadoAId: 'u2'),
        isFalse,
      );
    });
  });

  group('muestraBotonReabrir', () {
    test('solo en una SOLICITUD cerrada, para admin o soporte asignado', () {
      expect(
        muestraBotonReabrir(
          tipo: 'SOLICITUD',
          estado: 'CERRADO',
          userId: 'admin1',
          userRol: 'ADMIN',
          asignadoAId: 'u1',
        ),
        isTrue,
      );
    });
    test('no se muestra sobre una FALLA', () {
      expect(
        muestraBotonReabrir(
          tipo: 'FALLA',
          estado: 'CERRADO',
          userId: 'admin1',
          userRol: 'ADMIN',
          asignadoAId: 'u1',
        ),
        isFalse,
      );
    });
    test('no se muestra si la solicitud no está cerrada', () {
      expect(
        muestraBotonReabrir(
          tipo: 'SOLICITUD',
          estado: 'EN_REVISION',
          userId: 'admin1',
          userRol: 'ADMIN',
          asignadoAId: 'u1',
        ),
        isFalse,
      );
    });
    test('la credencial que pidió la solicitud no puede reabrirla', () {
      expect(
        muestraBotonReabrir(
          tipo: 'SOLICITUD',
          estado: 'CERRADO',
          userId: 'cred1',
          userRol: 'DESKTOP_CREDENTIAL',
          asignadoAId: 'u1',
        ),
        isFalse,
      );
    });
  });

  group('evaluarCierreSolicitud', () {
    test('bloquea PENDIENTE y CON_FALLA, no APLICADO ni OMITIDO', () {
      final items = [
        const ItemResultado(id: 1, equipoId: 10, resultado: 'PENDIENTE'),
        const ItemResultado(id: 2, equipoId: 11, resultado: 'CON_FALLA'),
        const ItemResultado(id: 3, equipoId: 12, resultado: 'APLICADO'),
        const ItemResultado(id: 4, equipoId: 13, resultado: 'OMITIDO'),
      ];
      final evaluacion = evaluarCierreSolicitud(items);
      expect(evaluacion.bloqueados.map((i) => i.id), [1, 2]);
      expect(evaluacion.omitidos.map((i) => i.id), [4]);
    });

    test('aplicar a unos y fallar otros deja la solicitud bloqueada', () {
      final items = [
        const ItemResultado(id: 1, equipoId: 10, resultado: 'APLICADO'),
        const ItemResultado(id: 2, equipoId: 11, resultado: 'CON_FALLA'),
      ];
      expect(evaluarCierreSolicitud(items).bloqueados, isNotEmpty);
    });

    test('todos aplicados u omitidos no bloquea nada', () {
      final items = [
        const ItemResultado(id: 1, equipoId: 10, resultado: 'APLICADO'),
        const ItemResultado(id: 2, equipoId: 11, resultado: 'OMITIDO'),
      ];
      expect(evaluarCierreSolicitud(items).bloqueados, isEmpty);
    });
  });

  group('requiereComentarioAlCerrar', () {
    test('exige comentario con al menos un omitido', () {
      final items = [const ItemResultado(id: 1, equipoId: 10, resultado: 'OMITIDO')];
      expect(requiereComentarioAlCerrar(items), isTrue);
    });
    test('no exige comentario sin omitidos', () {
      final items = [const ItemResultado(id: 1, equipoId: 10, resultado: 'APLICADO')];
      expect(requiereComentarioAlCerrar(items), isFalse);
    });
  });

  group('necesitaCategoriaAlCerrar', () {
    test('un laboratorio sin categoría la exige', () {
      expect(necesitaCategoriaAlCerrar(laboratorioId: 5, categoriaMantencionId: null), isTrue);
    });
    test('un laboratorio que ya trae categoría no la vuelve a exigir', () {
      expect(necesitaCategoriaAlCerrar(laboratorioId: 5, categoriaMantencionId: 2), isFalse);
    });
    test('un aula nunca exige categoría (excepción conocida)', () {
      expect(necesitaCategoriaAlCerrar(laboratorioId: null, categoriaMantencionId: null), isFalse);
    });
  });

  group('accionesDisponibles', () {
    test('PENDIENTE ofrece Aplicado, Con falla y Omitido', () {
      final acciones = accionesDisponibles('PENDIENTE', false);
      expect(acciones, hasLength(3));
      expect(
        acciones.whereType<AccionResultado>().map((a) => a.resultado),
        ['APLICADO', 'CON_FALLA', 'OMITIDO'],
      );
    });

    test('CON_FALLA sin falla abierta ofrece Reintentar, abrir falla y Omitir', () {
      final acciones = accionesDisponibles('CON_FALLA', false);
      expect(acciones, hasLength(3));
      expect(acciones[0], isA<AccionResultado>());
      expect((acciones[0] as AccionResultado).resultado, 'PENDIENTE');
      expect(acciones[1], isA<AccionAbrirFalla>());
      expect((acciones[2] as AccionResultado).resultado, 'OMITIDO');
    });

    test('APLICADO y OMITIDO no ofrecen ningún botón', () {
      expect(accionesDisponibles('APLICADO', false), isEmpty);
      expect(accionesDisponibles('OMITIDO', false), isEmpty);
    });

    test('una falla enlazada abierta bloquea cualquier resultado, no solo CON_FALLA', () {
      expect(accionesDisponibles('PENDIENTE', true), isEmpty);
      expect(accionesDisponibles('CON_FALLA', true), isEmpty);
      expect(accionesDisponibles(null, true), isEmpty);
    });
  });

  group('fallaAbiertaDe', () {
    test('ignora las fallas cerradas o canceladas', () {
      final fallas = [
        const FallaDerivadaResumen(id: 1, estado: 'CERRADO'),
        const FallaDerivadaResumen(id: 2, estado: 'CANCELADO'),
      ];
      expect(fallaAbiertaDe(fallas), isNull);
    });
    test('encuentra la falla abierta', () {
      final fallas = [
        const FallaDerivadaResumen(id: 1, estado: 'CERRADO'),
        const FallaDerivadaResumen(id: 2, estado: 'EN_REVISION'),
      ];
      expect(fallaAbiertaDe(fallas)?.id, 2);
    });
    test('sin fallas derivadas no hay falla abierta', () {
      expect(fallaAbiertaDe(null), isNull);
      expect(fallaAbiertaDe(const []), isNull);
    });
  });

  group('muestraAvisoExcepciones', () {
    test('solo con la solicitud CERRADA y cerradoConExcepciones', () {
      expect(
        muestraAvisoExcepciones(estado: 'CERRADO', cerradoConExcepciones: true),
        isTrue,
      );
      expect(
        muestraAvisoExcepciones(estado: 'CERRADO', cerradoConExcepciones: false),
        isFalse,
      );
      expect(
        muestraAvisoExcepciones(estado: 'EN_REVISION', cerradoConExcepciones: true),
        isFalse,
      );
    });
  });

  group('motivoSolicitud', () {
    MotivoSolicitud motivo({
      String? userId = 'u1',
      String? userRol = 'SOPORTE_TECNICO',
      String? asignadoAId,
      String estado = 'PENDIENTE',
    }) => motivoSolicitud(
          userId: userId,
          userRol: userRol,
          asignadoAId: asignadoAId,
          estado: estado,
        );

    test('el soporte asignado no necesita explicación', () {
      expect(motivo(asignadoAId: 'u1', estado: 'EN_REVISION'), MotivoSolicitud.ninguno);
    });

    test('pendiente sin asignar: hay que tomarla', () {
      expect(motivo(), MotivoSolicitud.sinAsignar);
    });

    test('asignada a otro soporte', () {
      expect(motivo(asignadoAId: 'u2'), MotivoSolicitud.asignadaAOtro);
    });

    test('el admin asignado no ejecuta por su rol', () {
      expect(
        motivo(userRol: 'ADMIN', asignadoAId: 'u1'),
        MotivoSolicitud.noEjecutaPorRol,
      );
    });

    test('cerrada o cancelada manda sobre el resto', () {
      expect(motivo(estado: 'CERRADO'), MotivoSolicitud.terminada);
      expect(motivo(asignadoAId: 'u2', estado: 'CANCELADO'), MotivoSolicitud.terminada);
      // Pero el asignado que sí ejecuta no recibe aviso ni estando cerrada:
      // sus botones los deciden `SolicitudCerrar` / `SolicitudReabrir`.
      expect(motivo(asignadoAId: 'u1', estado: 'CERRADO'), MotivoSolicitud.ninguno);
    });

    test('sin sesión no se ofrece nada', () {
      expect(motivo(userId: null, userRol: null), MotivoSolicitud.sinAsignar);
    });
  });

  group('textoMotivoSolicitud', () {
    test('cada motivo tiene su texto en español', () {
      expect(textoMotivoSolicitud(MotivoSolicitud.ninguno), '');
      expect(
        textoMotivoSolicitud(MotivoSolicitud.sinAsignar),
        'Toma este ticket para ejecutarla.',
      );
      expect(
        textoMotivoSolicitud(MotivoSolicitud.asignadaAOtro, asignadoANombre: 'Ana'),
        contains('la ejecuta Ana'),
      );
      expect(
        textoMotivoSolicitud(MotivoSolicitud.noEjecutaPorRol),
        contains('Solo el soporte asignado'),
      );
    });

    test('asignada a otro sin nombre no deja un hueco en la frase', () {
      final texto = textoMotivoSolicitud(MotivoSolicitud.asignadaAOtro, asignadoANombre: '  ');
      expect(texto, contains('el soporte asignado'));
      expect(texto, isNot(contains('  .')));
    });

    test('terminada distingue cerrada de cancelada', () {
      expect(
        textoMotivoSolicitud(MotivoSolicitud.terminada, estado: 'CERRADO'),
        contains('ya está cerrada'),
      );
      expect(
        textoMotivoSolicitud(MotivoSolicitud.terminada, estado: 'CANCELADO'),
        contains('cancelada'),
      );
    });
  });

  group('muestraTomarSolicitud', () {
    test('solo al soporte y solo sin asignar', () {
      expect(
        muestraTomarSolicitud(motivo: MotivoSolicitud.sinAsignar, userRol: 'SOPORTE_TECNICO'),
        isTrue,
      );
      expect(
        muestraTomarSolicitud(motivo: MotivoSolicitud.sinAsignar, userRol: 'ADMIN'),
        isFalse,
      );
      expect(
        muestraTomarSolicitud(motivo: MotivoSolicitud.asignadaAOtro, userRol: 'SOPORTE_TECNICO'),
        isFalse,
      );
      expect(
        muestraTomarSolicitud(motivo: MotivoSolicitud.terminada, userRol: 'SOPORTE_TECNICO'),
        isFalse,
      );
    });
  });
}
