import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:mobile_flutter/models/ticket_model.dart';
import 'package:mobile_flutter/providers/tickets_provider.dart';
import 'package:mobile_flutter/screens/tabs/map_tab.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/theme/app_theme.dart';
import 'package:mobile_flutter/utils/estado_presentacion.dart';

class _MapApi extends ApiService {
  _MapApi({this.estadoTecnico = 'FALLA_REPORTADA'});
  final String estadoTecnico;
  @override
  Future<List<dynamic>> getFloors() async => [
    {
      'id': 4,
      'numero': 4,
      'nombre': 'Piso 4',
      'tipo': 'LABORATORIO',
      'layoutJson': [
        [
          {'id': 'a', 'labId': 401, 'salaNombre': 'Laboratorio 401', 'x': 0, 'y': 0},
          {'id': 'b', 'labId': 402, 'salaNombre': 'Laboratorio 402', 'x': 1, 'y': 0},
          {'id': 'empty', 'x': 2, 'y': 0},
        ],
      ],
      'laboratorios': [
        {
          'id': 401,
          'nombre': 'Laboratorio 401',
          'layoutJson': [
            [
              {
                'id': 'eq-1', 'x': 0, 'y': 0, 'type': 'ESTUDIANTE',
                'equipo': {'id': 1, 'tipo': 'Computador', 'estadoOperativo': 'ACTIVO', 'estadoTecnico': estadoTecnico},
              },
              {
                'id': 'eq-2', 'x': 1, 'y': 0, 'type': 'ESTUDIANTE',
                'equipo': {'id': 2, 'tipo': 'Computador', 'estadoOperativo': 'ACTIVO', 'estadoTecnico': 'OK'},
              },
            ],
          ],
        },
        {
          'id': 402,
          'nombre': 'Laboratorio 402',
          'layoutJson': [],
          'equipos': [
            {'id': 4, 'estadoOperativo': 'ACTIVO', 'estadoTecnico': 'OK'},
          ],
        },
      ],
    },
  ];
}

class _Tickets extends TicketsProvider {
  _Tickets({this.estado = 'PENDIENTE'});
  final String estado;
  @override
  List<Ticket> get tickets => [
    Ticket(
      id: 'falla-1',
      titulo: 'Falla en equipo',
      estado: estado,
      tipo: 'FALLA',
      prioridad: 'MEDIA',
      fechaCreacion: DateTime(2026, 10, 1),
      laboratorioId: 401,
    ),
  ];
}

void main() {
  testWidgets('mapa lista espacios como filas D1 y marca fallas abiertas', (tester) async {
    SharedPreferences.setMockInitialValues({});
    await tester.pumpWidget(
      ChangeNotifierProvider<TicketsProvider>(
        create: (_) => _Tickets(),
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: Scaffold(body: MapTab(apiService: _MapApi())),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(tester.takeException(), isNull);
    expect(find.text('Piso 4 - Laboratorio'), findsOneWidget);
    expect(find.text('2 laboratorios'), findsOneWidget);
    expect(find.text('Selecciona un laboratorio o casilla para ver su información.'), findsOneWidget);
    expect(find.text('Lab'), findsNWidgets(2));
    expect(find.text('401'), findsOneWidget);
    expect(find.text('402'), findsOneWidget);
    final availableLabel = tester.widget<Text>(find.text('Lab').last);
    expect(availableLabel.style?.color?.toARGB32(), 0xFF15803D);
    final floorCard = tester.widgetList<Card>(find.byType(Card)).last;
    final floorShape = floorCard.shape! as RoundedRectangleBorder;
    expect(floorShape.borderRadius.resolve(TextDirection.ltr).topLeft.x, 16);
    final availableCell = tester.widget<Material>(find.byWidgetPredicate(
      (widget) => widget is Material &&
          widget.color == fondoEstadoEquipo('ACTIVO', AppTheme.lightPalette),
    ));
    expect(availableCell.borderRadius, BorderRadius.circular(8));
    expect(find.text('1'), findsOneWidget);
    expect(find.bySemanticsLabel(RegExp('Laboratorio 402.*1 equipos')), findsOneWidget);
  });
  testWidgets('el ticket reparado sigue contado sin ocultar el estado técnico vivo', (tester) async {
    SharedPreferences.setMockInitialValues({});
    for (final estado in ['EN_REPARACION', 'REPARADO', 'OK']) {
      await tester.pumpWidget(ChangeNotifierProvider<TicketsProvider>(
        key: ValueKey(estado),
        create: (_) => _Tickets(estado: 'REPARADO'),
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: Scaffold(body: MapTab(apiService: _MapApi(estadoTecnico: estado))),
        ),
      ));
      await tester.pumpAndSettle();
      final label = tester.widget<Text>(find.text('Lab').first);
      expect(label.style?.color, colorEstadoEquipo(estado == 'OK' ? 'ACTIVO' : estado, AppTheme.lightPalette));
      expect(find.bySemanticsLabel(RegExp('Laboratorio 401.*1 tickets abiertos')), findsOneWidget);
      expect(tester.takeException(), isNull);
    }
  });

}
