import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:mobile_flutter/models/user_model.dart' as auth_model;
import 'package:mobile_flutter/providers/auth_provider.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/screens/mantenciones_programadas_screen.dart';
import 'package:mobile_flutter/theme/app_theme.dart';

const _userId = 'soporte-1';

Map<String, dynamic> _row({
  int id = 10,
  String period = '2027-1',
  int labId = 3,
  String labName = 'Laboratorio A',
  String status = 'EN_REVISION',
  bool mine = true,
}) => {
  'id': id,
  'titulo': 'Mantención preventiva $id',
  'descripcion': 'Revisión semestral',
  'estado': status,
  'tipo': 'FALLA',
  'mantencionProgramada': true,
  'periodo': period,
  'prioridad': 'MEDIA',
  'fechaReporte': '2026-10-01T12:00:00.000Z',
  'laboratorioId': labId,
  'laboratorio': {'id': labId, 'nombre': labName},
  'asignaciones': mine
      ? [
          {'usuarioId': _userId, 'nombre': 'Soporte Uno'},
        ]
      : [
          {'usuarioId': 'otro', 'nombre': 'Otra persona'},
        ],
  'itemsEquipo': [],
  'progreso': {'total': 20, 'listos': 3, 'resueltos': 6},
};

class _FakeApi extends ApiService {
  _FakeApi(this.response);
  Future<List<dynamic>> Function()? response;
  int calls = 0;

  @override
  Future<List<dynamic>> getMantencionesProgramadas() async {
    calls++;
    return response?.call() ?? [_row()];
  }
}

class _Auth extends AuthProvider {
  _Auth()
    : testUser = auth_model.User(
        id: _userId,
        email: 'support@example.test',
        nombre: 'Soporte',
        apellido: 'Uno',
        rol: 'SOPORTE_TECNICO',
      ),
      super();

  final auth_model.User testUser;

  @override
  auth_model.User? get user => testUser;
}

Future<void> _pumpScreen(
  WidgetTester tester,
  _FakeApi api, {
  NavigatorObserver? observer,
}) async {
  await tester.pumpWidget(
    ChangeNotifierProvider<AuthProvider>(
      create: (_) => _Auth(),
      child: MaterialApp(
        navigatorObservers: observer == null ? [] : [observer],
        theme: AppTheme.lightTheme,
        darkTheme: AppTheme.darkTheme,
        home: MantencionesProgramadasScreen(key: ObjectKey(api), api: api),
      ),
    ),
  );
}

class _Observer extends NavigatorObserver {
  int pushes = 0;
  @override
  void didPush(Route<dynamic> route, Route<dynamic>? previousRoute) {
    pushes++;
  }
}

void main() {
  testWidgets('shows skeleton while the list request is pending', (
    tester,
  ) async {
    final pending = Completer<List<dynamic>>();
    final api = _FakeApi(() => pending.future);
    await _pumpScreen(tester, api);
    expect(find.byType(Card), findsNWidgets(3));
    pending.complete([_row()]);
    await tester.pumpAndSettle();
    expect(find.text('3 de 20 equipos listos · 6 resueltos'), findsOneWidget);
  });

  testWidgets('shows progress, assigned support and opens the detail', (
    tester,
  ) async {
    final api = _FakeApi(null);
    final observer = _Observer();
    await _pumpScreen(tester, api, observer: observer);
    await tester.pumpAndSettle();
    expect(find.text('Mantenciones programadas'), findsOneWidget);
    expect(find.text('Tomada por ti'), findsOneWidget);
    expect(find.text('La tomaron: Soporte Uno'), findsOneWidget);
    expect(find.text('3 de 20 equipos listos · 6 resueltos'), findsOneWidget);

    final cardTap = find.ancestor(
      of: find.text('Mantención preventiva 10'),
      matching: find.byType(InkWell),
    );
    expect(cardTap, findsOneWidget);
    final oldPushes = observer.pushes;
    tester.widget<InkWell>(cardTap).onTap!();
    await tester.pump();
    expect(observer.pushes, oldPushes + 1);
  });

  testWidgets('search matches maintenance title, laboratory and period', (tester) async {
    final api = _FakeApi(() async => [
      _row(id: 10, period: '2027-1', labName: 'Laboratorio Norte'),
      _row(id: 11, period: '2027-2', labName: 'Laboratorio Sur'),
    ]);
    await _pumpScreen(tester, api);
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Norte');
    await tester.pumpAndSettle();
    expect(find.text('Mantención preventiva 10'), findsOneWidget);
    expect(find.text('Mantención preventiva 11'), findsNothing);
    await tester.enterText(find.byType(TextField), '2027-2');
    await tester.pumpAndSettle();
    expect(find.text('Mantención preventiva 10'), findsNothing);
    expect(find.text('Mantención preventiva 11'), findsOneWidget);
  });

  testWidgets('filters by period, laboratory and participation', (
    tester,
  ) async {
    final api = _FakeApi(
      () async => [
        _row(id: 10, period: '2027-1', labId: 3, labName: 'Laboratorio A'),
        _row(
          id: 11,
          period: '2027-2',
          labId: 4,
          labName: 'Laboratorio B',
          mine: false,
        ),
      ],
    );
    await _pumpScreen(tester, api);
    await tester.pumpAndSettle();
    expect(find.text('Mantención preventiva 10'), findsOneWidget);
    expect(find.text('Mantención preventiva 11'), findsOneWidget);

    await tester.tap(find.byIcon(Icons.tune));
    await tester.pumpAndSettle();
    await tester.pumpAndSettle();
    await tester.tap(find.text('2027-2').last);
    await tester.tap(find.text('Aplicar'));
    await tester.pumpAndSettle();
    expect(find.text('Mantención preventiva 10'), findsNothing);
    expect(find.text('Mantención preventiva 11'), findsOneWidget);

    await tester.tap(find.byIcon(Icons.tune));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Laboratorio B').last);
    await tester.tap(find.text('Solo las que tomé'));
    await tester.tap(find.text('Aplicar'));
    await tester.pumpAndSettle();
    expect(find.text('No hay mantenciones con estos filtros.'), findsOneWidget);
  });

  testWidgets('filter sheet applies a status and active chips remove it', (tester) async {
    final api = _FakeApi(() async => [
      _row(id: 1, status: 'EN_REVISION'),
      _row(id: 2, status: 'REPARADO'),
    ]);
    await _pumpScreen(tester, api);
    await tester.pumpAndSettle();
    await tester.tap(find.byIcon(Icons.tune));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Completas').last);
    await tester.tap(find.text('Aplicar'));
    await tester.pumpAndSettle();
    expect(find.text('Mantención preventiva 1'), findsNothing);
    expect(find.text('Mantención preventiva 2'), findsOneWidget);
    expect(find.byType(InputChip), findsOneWidget);
    await tester.tap(find.byIcon(Icons.close).last);
    await tester.pumpAndSettle();
    expect(find.text('Cerradas · 1'), findsOneWidget);
    expect(find.text('Mantención preventiva 1'), findsOneWidget);
    expect(find.text('Mantención preventiva 2'), findsNothing);
  });

  testWidgets('filters remain usable at 320 dp in dark mode', (tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(320, 760);
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final api = _FakeApi(null);
    await tester.pumpWidget(
      ChangeNotifierProvider<AuthProvider>(
        create: (_) => _Auth(),
        child: MaterialApp(
          theme: AppTheme.darkTheme,
          themeMode: ThemeMode.dark,
          home: MantencionesProgramadasScreen(api: api),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byIcon(Icons.tune), findsOneWidget);
    await tester.tap(find.byIcon(Icons.tune));
    await tester.pumpAndSettle();
    expect(find.text('Período'), findsOneWidget);
    expect(find.text('Laboratorio'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('closed maintenances collapse by default and status filters reveal them', (tester) async {
    final api = _FakeApi(() async => [
      _row(id: 1, status: 'EN_REVISION'),
      _row(id: 2, status: 'REPARADO'),
      _row(id: 3, status: 'CANCELADO'),
    ]);
    await _pumpScreen(tester, api);
    await tester.pumpAndSettle();
    expect(find.text('Mantención preventiva 1'), findsOneWidget);
    expect(find.text('Mantención preventiva 2'), findsNothing);
    expect(find.text('Cerradas · 2'), findsOneWidget);

    await tester.tap(find.text('Cerradas · 2'));
    await tester.pumpAndSettle();
    expect(find.text('Mantención preventiva 2'), findsOneWidget);
    expect(find.text('Mantención preventiva 3'), findsOneWidget);

    await tester.tap(find.byIcon(Icons.tune));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Completas').last);
    await tester.tap(find.text('Aplicar'));
    await tester.pumpAndSettle();
    expect(find.text('Mantención preventiva 2'), findsOneWidget);
    expect(find.text('Mantención preventiva 3'), findsNothing);
    expect(find.text('Cerradas · 1'), findsNothing);
  });

  testWidgets('shows empty and retryable error states', (tester) async {
    final emptyApi = _FakeApi(() async => []);
    await _pumpScreen(tester, emptyApi);
    await tester.pumpAndSettle();
    expect(find.text('No hay mantenciones con estos filtros.'), findsOneWidget);

    final failThenSucceed = _FakeApi(
      () async => throw Exception('Sin conexión'),
    );
    await _pumpScreen(tester, failThenSucceed);
    await tester.pumpAndSettle();
    expect(find.textContaining('conexión'), findsOneWidget);
    failThenSucceed.response = () async => [_row()];
    await tester.tap(find.text('Reintentar'));
    await tester.pumpAndSettle();
    expect(find.text('Mantención preventiva 10'), findsOneWidget);
  });
}
