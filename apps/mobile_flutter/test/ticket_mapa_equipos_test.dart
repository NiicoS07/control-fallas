import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/models/laboratorio_model.dart';
import 'package:mobile_flutter/theme/app_theme.dart';
import 'package:mobile_flutter/utils/estado_presentacion.dart';
import 'package:mobile_flutter/services/realtime_service.dart';
import 'package:mobile_flutter/tickets/plano_equipos.dart';
import 'package:mobile_flutter/widgets/lab_map_view.dart';
import 'package:mobile_flutter/widgets/mini_plano.dart';
import 'package:mobile_flutter/widgets/ticket_mapa_equipos.dart';

/// El bloque "Dónde están" del detalle: qué muestra en cada estado de carga
/// y el enlace de toque entre el plano y la lista.
Map<String, dynamic> _celda(int x, int y, {int? equipoId, String? label}) => {
      'id': 's-$x-$y',
      'x': x,
      'y': y,
      'type': 'ESTUDIANTE',
      if (label != null) 'label': label,
      if (equipoId != null) 'equipoId': equipoId,
      if (equipoId != null)
        'equipo': {
          'id': equipoId,
          'tipo': {'nombre': 'PC', 'icono': 'laptop'},
          'estadoOperativo': 'ACTIVO',
          'estadoTecnico': 'FALLA_REPORTADA',
        },
    };

PlanoEspacio _plano() => PlanoEspacio.desdeLayout(
      Laboratorio.fromJson({
        'id': 1,
        'nombre': 'Lab 204',
        'layoutJson': [
          [_celda(0, 0, equipoId: 10), _celda(1, 0, equipoId: 11)],
          [_celda(0, 1, equipoId: 12, label: 'Mesa 7'), _celda(1, 1)],
        ],
      }).layoutJson,
    );

const _equipos = [
  EquipoEnPlano(
    equipoId: 10,
    nombre: 'Computador Dell',
    codigo: 'EQP-A',
    estado: 'Pendiente',
    color: Colors.amber,
  ),
  EquipoEnPlano(
    equipoId: 12,
    nombre: 'Proyector',
    codigo: 'EQP-C',
    estado: 'En Reparación',
    color: Colors.blue,
  ),
];

Widget _app(Widget hijo) => MaterialApp(
      theme: AppTheme.lightTheme,
      home: Scaffold(body: SingleChildScrollView(child: hijo)),
    );

void main() {
  group('estados del bloque', () {
    testWidgets('sin espacio conserva la lista sin dibujar el plano', (tester) async {
      await tester.pumpWidget(_app(TicketMapaEquipos(
        plano: _plano(),
        equipos: _equipos,
        onSeleccionar: (_) {},
      )));

      expect(find.text('Plano del laboratorio'), findsOneWidget);
      expect(find.text('Este ticket no tiene un laboratorio o aula asociado.'), findsOneWidget);
    });

    testWidgets('mientras carga lo dice, sin dibujar un plano vacío',
        (tester) async {
      await tester.pumpWidget(_app(TicketMapaEquipos(
        plano: null,
        cargando: true,
        laboratorioId: 1,
        equipos: _equipos,
        onSeleccionar: (_) {},
      )));

      expect(find.text('Plano del laboratorio'), findsOneWidget);
      expect(find.text('Cargando el plano...'), findsOneWidget);
      expect(find.byType(LabMapView), findsNothing);
    });

    testWidgets('si el plano no se pudo cargar, conserva la lista de equipos',
        (tester) async {
      await tester.pumpWidget(_app(TicketMapaEquipos(
        plano: null,
        cargando: false,
        laboratorioId: 1,
        equipos: _equipos,
        onSeleccionar: (_) {},
      )));

      expect(find.text('Plano del laboratorio'), findsOneWidget);
      expect(find.text('Este laboratorio o aula no tiene plano disponible.'), findsOneWidget);
    });

    testWidgets('un espacio sin plano guardado conserva la lista de equipos',
        (tester) async {
      await tester.pumpWidget(_app(TicketMapaEquipos(
        plano: PlanoEspacio.vacio,
        laboratorioId: 1,
        equipos: _equipos,
        onSeleccionar: (_) {},
      )));

      expect(find.text('Plano del laboratorio'), findsOneWidget);
      expect(find.text('Este laboratorio o aula no tiene plano disponible.'), findsOneWidget);
    });

    testWidgets('con plano pero sin equipos ubicados, lo dice claramente',
        (tester) async {
      await tester.pumpWidget(_app(TicketMapaEquipos(
        plano: _plano(),
        laboratorioId: 1,
        equipos: const [
          EquipoEnPlano(
            equipoId: 999,
            nombre: 'PC',
            estado: 'Pendiente',
            color: Colors.amber,
          ),
        ],
        onSeleccionar: (_) {},
      )));

      expect(
        find.text('El equipo no está ubicado en el plano.'),
        findsOneWidget,
      );
      expect(find.byType(LabMapView), findsNothing);
    });

    testWidgets('avisa cuántos equipos del ticket quedaron fuera del plano',
        (tester) async {
      await tester.pumpWidget(_app(TicketMapaEquipos(
        plano: _plano(),
        laboratorioId: 1,
        equipos: const [
          ..._equipos,
          EquipoEnPlano(
            equipoId: 999,
            nombre: 'Sin ubicar',
            estado: 'Pendiente',
            color: Colors.amber,
          ),
        ],
        onSeleccionar: (_) {},
      )));

      expect(
        find.text('1 equipo del ticket no está ubicado en el plano.'),
        findsOneWidget,
      );
    });

    testWidgets('la nota reemplaza la ayuda cuando hay algo que avisar',
        (tester) async {
      await tester.pumpWidget(_app(TicketMapaEquipos(
        plano: _plano(),
        laboratorioId: 1,
        equipos: _equipos,
        nota: 'Resaltados los equipos que todavía faltan en este ticket.',
        onSeleccionar: (_) {},
      )));

      expect(
        find.text('Resaltados los equipos que todavía faltan en este ticket.'),
        findsOneWidget,
      );
      expect(find.text('Toca un puesto para verlo en la lista.'), findsNothing);
    });
  });

  group('enlace plano <-> lista', () {
    testWidgets('tocar un puesto avisa qué equipo es', (tester) async {
      final tocados = <int>[];
      await tester.pumpWidget(_app(TicketMapaEquipos(
        plano: _plano(),
        laboratorioId: 1,
        equipos: _equipos,
        onSeleccionar: tocados.add,
      )));

      // El minimapa activa puestos de equipos, sin incluir los pasillos.
      final puestos = find.descendant(
        of: find.byType(MiniPlano),
        matching: find.byIcon(Icons.computer),
      );
      await tester.tap(puestos.first);
      await tester.pump();

      expect(tocados, [10]);
    });

    testWidgets('el plano no repite la ficha ni los datos de la lista de equipos',
        (tester) async {
      await tester.pumpWidget(_app(TicketMapaEquipos(
        plano: _plano(),
        laboratorioId: 1,
        equipos: _equipos,
        seleccionado: 12,
        onSeleccionar: (_) {},
      )));

      expect(find.text('Plano del laboratorio'), findsOneWidget);
      expect(find.byType(MiniPlano), findsOneWidget);
      expect(find.text('Proyector'), findsNothing);
      expect(find.text('EQP-C'), findsNothing);
      expect(find.text('En Reparación'), findsNothing);
    });

    testWidgets('sin selección el plano no agrega ficha, código ni leyenda',
        (tester) async {
      await tester.pumpWidget(_app(TicketMapaEquipos(
        plano: _plano(),
        laboratorioId: 1,
        equipos: _equipos,
        onSeleccionar: (_) {},
      )));

      expect(find.text('Pendiente'), findsNothing);
      expect(find.text('En Reparación'), findsNothing);
      expect(find.text('EQP-C'), findsNothing);
    });
  });

  group('LabMapView', () {
    testWidgets('solo las celdas con equipo responden al toque',
        (tester) async {
      final tocadas = <int?>[];
      await tester.pumpWidget(_app(LabMapView(
        layout: _plano().layout,
        resaltados: {10: Colors.amber},
        onTapCelda: (celda) => tocadas.add(celda.equipoId),
      )));

      // Cuatro puestos dibujados: tres con equipo (10, 11, 12) y uno libre.
      final puestos = find.descendant(
        of: find.byType(LabMapView),
        matching: find.byType(GestureDetector),
      );
      expect(puestos, findsNWidgets(4));

      // El puesto libre no avisa de nada; el del equipo 12, sí.
      await tester.tap(puestos.at(3));
      await tester.pump();
      expect(tocadas, isEmpty);

      await tester.tap(puestos.at(2));
      await tester.pump();
      expect(tocadas, [12]);
    });

    testWidgets('sin celdas, lo dice en vez de dibujar una grilla vacía',
        (tester) async {
      await tester.pumpWidget(_app(const LabMapView(layout: [])));
      expect(find.text('No hay layout disponible'), findsOneWidget);
    });
  });
  testWidgets('el minimapa actualiza colores vivos sobre el mismo plano cacheado', (tester) async {
    final plano = _plano();
    for (final estado in ['FALLA_REPORTADA', 'EN_REPARACION', 'REPARADO', 'OK']) {
      await tester.pumpWidget(_app(TicketMapaEquipos(
        plano: plano,
        laboratorioId: 1,
        seleccionado: 10,
        equipos: [EquipoEnPlano(
          equipoId: 10, nombre: 'PC', estado: estado, color: Colors.blue,
          estadoTecnico: estado, estadoOperativo: 'ACTIVO',
        )],
        onSeleccionar: (_) {},
      )));
      await tester.pump();
      final mini = find.byType(MiniPlano);
      expect(find.descendant(of: mini, matching: find.byWidgetPredicate((widget) =>
        widget is Material && widget.color == fondoEstadoEquipo(estado, AppTheme.lightPalette))), findsWidgets);
      expect(find.descendant(of: mini, matching: find.byWidgetPredicate((widget) =>
        widget is Icon && widget.color == colorEstadoEquipo(estado, AppTheme.lightPalette))), findsWidgets);
      expect(plano.layout.first.first.equipo!.estadoTecnico, 'FALLA_REPORTADA');
    }
  });

  test('un evento técnico invalida el ticket aunque no cambie el padre', () {
    expect(RealtimeService.invalidatesEquipment(['tenant:T:equipment:detail:10'], [10]), isTrue);
    expect(RealtimeService.invalidatesEquipment(['tenant:T:equipment:detail:100'], [10]), isFalse);
    expect(RealtimeService.invalidatesSpace(['tenant:T:lab:4:layout'], laboratorioId: 4), isTrue);
    expect(RealtimeService.invalidatesSpace(['tenant:T:classroom:4:layout'], aulaId: 4), isTrue);
  });

}
