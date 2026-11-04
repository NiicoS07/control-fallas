import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/tickets/orden_equipos.dart';

/// Equipo de prueba: lo mínimo que el criterio de orden mira.
class _Equipo {
  final int id;
  final String estado;
  final String? resultado;
  final int? posicion;

  const _Equipo(this.id, {this.estado = 'PENDIENTE', this.resultado, this.posicion});

  @override
  String toString() => '#$id($estado${resultado != null ? '/$resultado' : ''}@$posicion)';
}

List<int> _ids(Iterable<_Equipo> items) => items.map((e) => e.id).toList();

EquiposFalla<_Equipo> _falla(List<_Equipo> items) => ordenarEquiposFalla(
      items,
      estado: (e) => e.estado,
      id: (e) => e.id,
      posicion: (e) => e.posicion,
    );

List<_Equipo> _solicitud(List<_Equipo> items) => ordenarEquiposSolicitud(
      items,
      resultado: (e) => e.resultado,
      id: (e) => e.id,
      posicion: (e) => e.posicion,
    );

void main() {
  group('grupoFalla', () {
    test('en reparación, con falla y reparado en ese orden', () {
      expect(grupoFalla('EN_REVISION'), GrupoFalla.enReparacion);
      expect(grupoFalla('PENDIENTE'), GrupoFalla.conFalla);
      expect(grupoFalla('REPARADO'), GrupoFalla.reparado);
      expect(grupoFalla('CERRADO'), GrupoFalla.reparado);
      expect(GrupoFalla.enReparacion.index, lessThan(GrupoFalla.conFalla.index));
      expect(GrupoFalla.conFalla.index, lessThan(GrupoFalla.reparado.index));
    });

    test('un estado desconocido se trata como pendiente, no como terminado', () {
      expect(grupoFalla('LO_QUE_SEA'), GrupoFalla.conFalla);
    });
  });

  group('grupoSolicitud', () {
    test('con falla, pendiente, omitido y aplicado en ese orden', () {
      expect(grupoSolicitud('CON_FALLA'), GrupoSolicitud.conFalla);
      expect(grupoSolicitud('PENDIENTE'), GrupoSolicitud.pendiente);
      expect(grupoSolicitud(null), GrupoSolicitud.pendiente);
      expect(grupoSolicitud('OMITIDO'), GrupoSolicitud.omitido);
      expect(grupoSolicitud('APLICADO'), GrupoSolicitud.aplicado);
      expect(GrupoSolicitud.conFalla.index, lessThan(GrupoSolicitud.pendiente.index));
      expect(GrupoSolicitud.pendiente.index, lessThan(GrupoSolicitud.omitido.index));
      expect(GrupoSolicitud.omitido.index, lessThan(GrupoSolicitud.aplicado.index));
    });
  });

  group('ordenarEquiposFalla', () {
    test('agrupa por estado y deja los reparados aparte', () {
      final orden = _falla(const [
        _Equipo(1, estado: 'REPARADO', posicion: 0),
        _Equipo(2, estado: 'PENDIENTE', posicion: 1),
        _Equipo(3, estado: 'EN_REVISION', posicion: 2),
        _Equipo(4, estado: 'CERRADO', posicion: 3),
      ]);
      expect(_ids(orden.enCurso), [3, 2]);
      expect(_ids(orden.reparados), [1, 4]);
      expect(_ids(orden.todos), [3, 2, 1, 4]);
    });

    test('dentro de un grupo manda la posición en el plano y después el id', () {
      final orden = _falla(const [
        _Equipo(50, posicion: 9),
        _Equipo(10, posicion: 2),
        _Equipo(30, posicion: 2),
        _Equipo(20, posicion: 0),
      ]);
      // posición 0, luego los dos de la posición 2 por id, luego la 9.
      expect(_ids(orden.enCurso), [20, 10, 30, 50]);
    });

    test('los equipos sin posición van al final de su grupo, no mezclados', () {
      final orden = _falla(const [
        _Equipo(1),
        _Equipo(2, posicion: 5),
        _Equipo(3),
        _Equipo(4, posicion: 1),
      ]);
      expect(_ids(orden.enCurso), [4, 2, 1, 3]);
    });

    test('el orden no depende del orden de entrada (es estable por id)', () {
      const items = [
        _Equipo(7, estado: 'PENDIENTE'),
        _Equipo(3, estado: 'EN_REVISION'),
        _Equipo(5, estado: 'PENDIENTE'),
      ];
      final directo = _ids(_falla(items).todos);
      final alReves = _ids(_falla(items.reversed.toList()).todos);
      expect(directo, alReves);
      expect(directo, [3, 5, 7]);
    });

    test('reparar un equipo lo saca de en curso sin tocar el resto', () {
      const antes = [
        _Equipo(1, estado: 'EN_REVISION', posicion: 0),
        _Equipo(2, estado: 'PENDIENTE', posicion: 1),
      ];
      const despues = [
        _Equipo(1, estado: 'REPARADO', posicion: 0),
        _Equipo(2, estado: 'PENDIENTE', posicion: 1),
      ];
      expect(_ids(_falla(antes).enCurso), [1, 2]);
      expect(_ids(_falla(despues).enCurso), [2]);
      expect(_ids(_falla(despues).reparados), [1]);
    });

    test('grupos vacíos y lista vacía no revientan', () {
      final vacia = _falla(const []);
      expect(vacia.enCurso, isEmpty);
      expect(vacia.reparados, isEmpty);
      expect(vacia.todos, isEmpty);

      final soloReparados = _falla(const [_Equipo(1, estado: 'REPARADO')]);
      expect(soloReparados.enCurso, isEmpty);
      expect(_ids(soloReparados.reparados), [1]);
    });

    test('no muta la lista que recibe', () {
      final items = [const _Equipo(2, posicion: 1), const _Equipo(1, posicion: 0)];
      _falla(items);
      expect(_ids(items), [2, 1]);
    });
  });

  group('ordenarEquiposSolicitud', () {
    test('con falla, pendientes, omitidos y aplicados', () {
      final orden = _solicitud(const [
        _Equipo(1, resultado: 'APLICADO', posicion: 0),
        _Equipo(2, resultado: 'OMITIDO', posicion: 1),
        _Equipo(3, resultado: 'PENDIENTE', posicion: 2),
        _Equipo(4, resultado: 'CON_FALLA', posicion: 3),
        _Equipo(5, resultado: null, posicion: 4),
      ]);
      expect(_ids(orden), [4, 3, 5, 2, 1]);
    });

    test('dentro del grupo sigue mandando la posición', () {
      final orden = _solicitud(const [
        _Equipo(1, resultado: 'PENDIENTE', posicion: 7),
        _Equipo(2, resultado: 'PENDIENTE', posicion: 3),
      ]);
      expect(_ids(orden), [2, 1]);
    });

    test('lista vacía no revienta', () {
      expect(_solicitud(const []), isEmpty);
    });
  });

  group('ClaveOrdenEquipo', () {
    test('compara grupo, después posición y después id', () {
      const a = ClaveOrdenEquipo(grupo: 0, posicion: 5, id: 9);
      const b = ClaveOrdenEquipo(grupo: 1, posicion: 0, id: 1);
      const c = ClaveOrdenEquipo(grupo: 0, posicion: 5, id: 10);
      expect(a.compareTo(b), lessThan(0));
      expect(a.compareTo(c), lessThan(0));
      expect(a.compareTo(a), 0);
    });

    test('sin posición pierde contra cualquiera con posición', () {
      const ubicado = ClaveOrdenEquipo(grupo: 0, posicion: 99, id: 1);
      const suelto = ClaveOrdenEquipo(grupo: 0, id: 2);
      expect(suelto.compareTo(ubicado), greaterThan(0));
      expect(ubicado.compareTo(suelto), lessThan(0));
    });
  });
}
