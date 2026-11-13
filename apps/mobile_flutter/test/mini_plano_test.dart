import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/models/laboratorio_model.dart';
import 'package:mobile_flutter/theme/app_theme.dart';
import 'package:mobile_flutter/utils/mini_plano_helpers.dart';
import 'package:mobile_flutter/utils/estado_presentacion.dart';
import 'package:mobile_flutter/widgets/mini_plano.dart';
import 'package:mobile_flutter/widgets/map_skeleton.dart';
import 'dart:async';

void main() {
  final layout = parseLayoutJson([
    [
      {'x': 0, 'y': 0, 'type': 'ESTUDIANTE', 'equipoId': 12},
      {'x': 1, 'y': 0, 'type': 'PASILLO'},
      {'x': 2, 'y': 0, 'type': 'PROYECTOR', 'equipoId': 13},
    ],
  ]);

  test('deriva posición base uno, incluyendo casillas anteriores', () {
    expect(
      derivarPosicionMiniPlano(layout, 13)?.descripcion,
      'Fila 1, posición 3',
    );
    expect(derivarPosicionMiniPlano(layout, 404), isNull);
  });

  test('clasifica tipos de ticket para compatibilidad con callers antiguos', () {
    expect(esFallaMiniPlano('FALLA'), isTrue);
    expect(esFallaMiniPlano('SOLICITUD'), isFalse);
    expect(esFallaMiniPlano('MANTENCION'), isFalse);
  });

  testWidgets('selecciona equipo en modo uno y muestra estado accesible', (
    tester,
  ) async {
    List<int> seleccion = [];
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: Scaffold(
          body: MiniPlano(
            layout: layout,
            modo: MiniPlanoModo.uno,
            onSeleccionar: (value) => seleccion = value,
          ),
        ),
      ),
    );
    final cell = tester.widget<Material>(find.ancestor(
      of: find.byIcon(Icons.computer).first,
      matching: find.byType(Material),
    ).first);
    expect(cell.borderRadius, BorderRadius.circular(8));
    await tester.tap(find.byIcon(Icons.computer).first);
    expect(seleccion, [12]);
    expect(find.bySemanticsLabel(RegExp('Equipo 12')), findsOneWidget);
  });

  testWidgets('asiento sin equipo queda vacío y solo el equipo asignado se toca', (tester) async {
    final layoutConAsientos = parseLayoutJson([
      [
        {'x': 0, 'y': 0, 'type': 'ESTUDIANTE'},
        {'x': 1, 'y': 0, 'type': 'ESTUDIANTE', 'equipoId': 44},
        {'x': 2, 'y': 0, 'type': 'ESTUDIANTE'},
      ],
    ]);
    var tappedId = 0;
    await tester.pumpWidget(MaterialApp(
      theme: AppTheme.lightTheme,
      home: Scaffold(
        body: MiniPlano(
          layout: layoutConAsientos,
          onEquipoTap: (id) => tappedId = id,
        ),
      ),
    ));
    expect(find.byIcon(Icons.computer), findsOneWidget);
    await tester.tap(find.byIcon(Icons.computer));
    expect(tappedId, 44);
  });

  testWidgets('sin plano muestra aviso en lugar de una grilla vacía', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: Scaffold(body: MiniPlano(layout: [])),
      ),
    );
    expect(
      find.text('Este laboratorio no tiene plano disponible.'),
      findsOneWidget,
    );
  });

  testWidgets('marca FALLA y SOLICITUD con el mismo anillo azul fijo', (tester) async {
    final statusLayout = parseLayoutJson([
      [
        {
          'x': 0,
          'y': 0,
          'type': 'ESTUDIANTE',
          'equipo': {
            'id': 12,
            'tipo': 'Computador',
            'estadoOperativo': 'ACTIVO',
            'estadoTecnico': 'OK',
          },
        },
      ],
    ]);
    for (final tipo in ['FALLA', 'SOLICITUD']) {
      await tester.pumpWidget(MaterialApp(
        theme: AppTheme.lightTheme,
        home: Scaffold(
          body: MiniPlano(
            layout: statusLayout,
            equiposResaltados: const [12],
            tipoMarca: tipo,
            marcaEstatica: true,
          ),
        ),
      ));
      final icon = find.byIcon(Icons.computer);
      expect(
        find.ancestor(of: icon, matching: find.byWidgetPredicate(
          (widget) => widget is Material &&
              widget.color == fondoEstadoEquipo('OK', AppTheme.lightPalette),
        )),
        findsOneWidget,
        reason: 'la marca de ticket no debe tapar el color de estado',
      );
      final cell = tester.widget<AnimatedContainer>(
        find.ancestor(of: icon, matching: find.byType(AnimatedContainer)).first,
      );
      final border = (cell.decoration! as BoxDecoration).border! as Border;
      expect(border.top.color.toARGB32(), 0x997AA7E8);
      expect(border.top.width, 1.5);
    }
  });

  testWidgets('marca temporal pulsa dos veces y vuelve al color de estado', (tester) async {
    final statusLayout = parseLayoutJson([
      [
        {
          'x': 0,
          'y': 0,
          'type': 'ESTUDIANTE',
          'equipo': {
            'id': 12,
            'tipo': 'Computador',
            'estadoOperativo': 'ACTIVO',
            'estadoTecnico': 'OK',
          },
        },
      ],
    ]);
    await tester.pumpWidget(MaterialApp(
      theme: AppTheme.lightTheme,
      home: Scaffold(
        body: MiniPlano(layout: statusLayout, equiposResaltados: const [12]),
      ),
    ));
    await tester.pump();
    var cell = tester.widget<AnimatedContainer>(
      find.ancestor(
        of: find.byIcon(Icons.computer),
        matching: find.byType(AnimatedContainer),
      ).first,
    );
    expect(
      ((cell.decoration! as BoxDecoration).border! as Border).top.color.a,
      lessThan(.7),
    );
    await tester.pump(const Duration(milliseconds: 2200));
    await tester.pump(const Duration(milliseconds: 200));
    cell = tester.widget<AnimatedContainer>(
      find.ancestor(
        of: find.byIcon(Icons.computer),
        matching: find.byType(AnimatedContainer),
      ).first,
    );
    final border = (cell.decoration! as BoxDecoration).border! as Border;
    expect(border.top.color, bordeEstadoEquipo('OK', AppTheme.lightPalette));
    expect(border.top.width, 1);
    expect(
      find.byWidgetPredicate((widget) => widget is Material &&
          widget.color == fondoEstadoEquipo('OK', AppTheme.lightPalette)),
      findsOneWidget,
    );
  });

  testWidgets('reducir animaciones deja el anillo tenue y lo apaga a los 3 s', (tester) async {
    final statusLayout = parseLayoutJson([
      [
        {
          'x': 0,
          'y': 0,
          'type': 'ESTUDIANTE',
          'equipo': {
            'id': 12,
            'tipo': 'Computador',
            'estadoOperativo': 'ACTIVO',
            'estadoTecnico': 'OK',
          },
        },
      ],
    ]);
    await tester.pumpWidget(MaterialApp(
      theme: AppTheme.lightTheme,
      home: MediaQuery(
        data: const MediaQueryData(disableAnimations: true),
        child: Scaffold(
          body: MiniPlano(layout: statusLayout, equiposResaltados: const [12]),
        ),
      ),
    ));
    await tester.pump();
    var cell = tester.widget<AnimatedContainer>(
      find.ancestor(
        of: find.byIcon(Icons.computer),
        matching: find.byType(AnimatedContainer),
      ).first,
    );
    var border = (cell.decoration! as BoxDecoration).border! as Border;
    expect(border.top.color.a, lessThan(.7));
    expect(border.top.width, 1.5);

    await tester.pump(const Duration(milliseconds: 3000));
    await tester.pump(const Duration(milliseconds: 200));
    cell = tester.widget<AnimatedContainer>(
      find.ancestor(
        of: find.byIcon(Icons.computer),
        matching: find.byType(AnimatedContainer),
      ).first,
    );
    border = (cell.decoration! as BoxDecoration).border! as Border;
    expect(border.top.color, bordeEstadoEquipo('OK', AppTheme.lightPalette));
    expect(border.top.width, 1);
  });

  testWidgets('las celdas asignadas reflejan estado; sin estado quedan neutras', (tester) async {
    final statuses = ['OK', 'EN_REPARACION', 'REPARADO', 'FALLA_REPORTADA'];
    final cells = <Map<String, dynamic>>[];
    for (var index = 0; index < statuses.length; index++) {
      cells.add({
        'x': index,
        'y': 0,
        'type': 'ESTUDIANTE',
        'equipo': {
          'id': index + 1,
          'tipo': 'Computador',
          'estadoOperativo': 'ACTIVO',
          'estadoTecnico': statuses[index],
        },
      });
    }
    cells.add({'x': 4, 'y': 0, 'type': 'ESTUDIANTE', 'equipoId': 5});
    final statusLayout = parseLayoutJson([cells]);
    final palette = AppTheme.lightPalette;

    await tester.pumpWidget(MaterialApp(
      theme: AppTheme.lightTheme,
      home: Scaffold(body: MiniPlano(layout: statusLayout)),
    ));

    for (final status in statuses) {
      expect(
        find.byWidgetPredicate((widget) =>
            widget is Material &&
            widget.color == fondoEstadoEquipo(status, palette)),
        findsOneWidget,
        reason: '$status debe tintar su celda con su color de estado',
      );
      expect(
        find.byWidgetPredicate((widget) =>
            widget is Icon &&
            widget.color == colorEstadoEquipo(status, palette)),
        findsOneWidget,
        reason: 'el icono $status debe usar el color de estado',
      );
    }
    expect(
      find.byWidgetPredicate((widget) =>
          widget is Material && widget.color == palette.card),
      findsOneWidget,
      reason: 'una celda sin datos de estado debe conservar el neutro',
    );
    expect(
      find.byWidgetPredicate((widget) =>
          widget is Icon && widget.color == palette.mutedForeground),
      findsOneWidget,
      reason: 'un equipo sin datos de estado debe tener icono neutro',
    );
  });

  testWidgets('mini plano muestra skeleton mientras carga y luego el plano', (tester) async {
    final completer = Completer<List<List<Slot>>>();
    await tester.pumpWidget(MaterialApp(
      theme: AppTheme.lightTheme,
      home: Scaffold(
        body: MiniPlanoUbicacionEquipo(
          espacioId: 1,
          equipoId: 12,
          cargarLayout: () => completer.future,
        ),
      ),
    ));
    expect(find.byType(MapSkeleton), findsOneWidget);
    completer.complete(layout);
    await tester.pump();
    expect(find.byType(MapSkeleton), findsNothing);
    expect(find.text('Fila 1, posición 1'), findsOneWidget);
  });

  testWidgets('map skeleton deja su pulso estático con animaciones reducidas', (tester) async {
    await tester.pumpWidget(MaterialApp(
      theme: AppTheme.lightTheme,
      home: MediaQuery(
        data: const MediaQueryData(disableAnimations: true),
        child: const Scaffold(body: MapSkeleton()),
      ),
    ));
    final firstOpacity = tester.widget<Opacity>(find.byType(Opacity)).opacity;
    await tester.pump(const Duration(seconds: 2));
    expect(tester.widget<Opacity>(find.byType(Opacity)).opacity, firstOpacity);
  });
}
