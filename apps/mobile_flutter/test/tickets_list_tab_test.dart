import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:mobile_flutter/models/ticket_model.dart';
import 'package:mobile_flutter/models/user_model.dart' as auth_model;
import 'package:mobile_flutter/providers/auth_provider.dart';
import 'package:mobile_flutter/providers/tickets_provider.dart';
import 'package:mobile_flutter/screens/tabs/tickets_list_tab.dart';
import 'package:mobile_flutter/screens/home_screen.dart';
import 'package:mobile_flutter/screens/mantenciones_programadas_screen.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/theme/app_theme.dart';
import 'package:mobile_flutter/widgets/mantenciones_programadas_button.dart';

const _userId = 'soporte-1';

Ticket _ticket({
  required String id,
  required String tipo,
  required String estado,
  bool programada = false,
}) => Ticket.fromJson({
  'id': id,
  'titulo': 'Ticket $id',
  'estado': estado,
  'tipo': tipo,
  'prioridad': 'MEDIA',
  'fechaReporte': '2026-10-01T12:00:00.000Z',
  'asignadoA': _userId,
  'asignadoANombre': 'Soporte',
  'mantencionProgramada': programada,
  if (programada) 'asignaciones': [{'usuarioId': _userId, 'nombre': 'Soporte'}],
});

class _Tickets extends TicketsProvider {
  _Tickets(this.data);
  final List<Ticket> data;

  @override
  List<Ticket> get tickets => data;
  @override
  bool get isLoading => false;
  @override
  bool get hasCache => true;
  @override
  String? get error => null;
  int sequence = 0;
  List<Ticket> added = const [];
  @override
  int get realtimeSequence => sequence;
  @override
  List<Ticket> get realtimeAddedTickets => added;
  void emitRealtime(List<Ticket> tickets) {
    data.addAll(tickets);
    added = tickets;
    sequence++;
    notifyListeners();
  }
  @override
  Future<void> loadTickets({bool forceRefresh = false, bool silent = false, bool countRealtimeNew = false}) async {}
  @override
  Future<void> refreshTickets() async {}
}

class _Auth extends AuthProvider {
  _Auth(this._testUser);
  final auth_model.User _testUser;

  @override
  auth_model.User? get user => _testUser;
}

class _ProgramadasApi extends ApiService {
  @override
  Future<List<dynamic>> getMantencionesProgramadas() async => [];
}

Future<void> _pumpTab(WidgetTester tester, List<Ticket> tickets) async {
  SharedPreferences.setMockInitialValues({});
  await tester.pumpWidget(
    MultiProvider(
      providers: [
        ChangeNotifierProvider<TicketsProvider>(create: (_) => _Tickets(tickets)),
        ChangeNotifierProvider<AuthProvider>(
          create: (_) => _Auth(auth_model.User(
            id: _userId,
            email: 'support@example.test',
            nombre: 'Soporte',
            apellido: 'Uno',
            rol: 'SOPORTE_TECNICO',
          )),
        ),
      ],
      child: MaterialApp(
        theme: AppTheme.lightTheme,
        darkTheme: AppTheme.darkTheme,
        home: const Scaffold(body: TicketsListTab.myTickets()),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('empty states name the selected type and active filters', (tester) async {
    await _pumpTab(tester, []);

    await tester.tap(find.text('Solicitudes'));
    await tester.pumpAndSettle();
    expect(find.text('No hay solicitudes abiertas'), findsOneWidget);

    await _pumpTab(tester, [_ticket(id: '1', tipo: 'SOLICITUD', estado: 'PENDIENTE')]);
    await tester.tap(find.text('Pendiente'));
    await tester.pumpAndSettle();
    expect(find.text('Ningún ticket coincide con los filtros'), findsOneWidget);
    expect(find.text('Limpiar filtros'), findsOneWidget);
  });

  testWidgets('closed section follows the empty-open state and expands/collapses', (tester) async {
    await _pumpTab(tester, [
      _ticket(id: '1', tipo: 'FALLA', estado: 'CERRADO'),
      _ticket(id: '2', tipo: 'FALLA', estado: 'REPARADO'),
    ]);
    expect(find.text('No hay fallas abiertas'), findsOneWidget);
    expect(find.text('Cerrados · 2'), findsOneWidget);
    expect(
      tester.getTopLeft(find.text('No hay fallas abiertas')).dy,
      lessThan(tester.getTopLeft(find.text('Cerrados · 2')).dy),
    );

    await tester.tap(find.text('Cerrados · 2'));
    await tester.pumpAndSettle();
    expect(find.text('Ticket 1'), findsOneWidget);
    expect(find.text('Ticket 2'), findsOneWidget);
    await tester.tap(find.text('Cerrados · 2'));
    await tester.pumpAndSettle();
    expect(find.text('Ticket 1'), findsNothing);
  });

  testWidgets('Mantenciones button displays a badge only when a count exists', (tester) async {
    var taps = 0;
    Future<void> pumpButton(int? count) => tester.pumpWidget(MaterialApp(
      theme: AppTheme.lightTheme,
      home: Scaffold(
        appBar: AppBar(actions: [
          MantencionesProgramadasButton(
            pendientes: count,
            onPressed: () => taps++,
          ),
        ]),
      ),
    ));

    await pumpButton(null);
    expect(find.byTooltip('Mantenciones programadas'), findsOneWidget);
    expect(find.text('3'), findsNothing);
    await pumpButton(3);
    expect(find.text('3'), findsOneWidget);
    await tester.tap(find.byTooltip('Mantenciones programadas'));
    expect(taps, 1);
  });

  testWidgets('there is no loose programmed-maintenance filter chip', (tester) async {
    await _pumpTab(tester, []);
    expect(find.text('Mantenciones programadas'), findsNothing);
  });

  testWidgets('AppBar entry opens the separate scheduled-maintenance screen', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final auth = _Auth(auth_model.User(
      id: _userId,
      email: '',
      nombre: 'Soporte',
      apellido: '',
      rol: 'SOPORTE_TECNICO',
    ));
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider<TicketsProvider>(create: (_) => _Tickets([
            _ticket(id: 'normal', tipo: 'FALLA', estado: 'PENDIENTE'),
            _ticket(id: 'plan', tipo: 'FALLA', estado: 'EN_REVISION', programada: true),
            _ticket(id: 'plan-cerrado', tipo: 'FALLA', estado: 'CERRADO', programada: true),
          ])),
          ChangeNotifierProvider<AuthProvider>.value(value: auth),
        ],
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: Scaffold(
            appBar: AppBar(actions: [
              MantencionesProgramadasButton(
                pendientes: 1,
                onPressed: () => Navigator.of(tester.element(find.byType(AppBar))).push(
                  MaterialPageRoute<void>(
                    builder: (_) => MantencionesProgramadasScreen(
                      api: _ProgramadasApi(),
                    ),
                  ),
                ),
              ),
            ]),
            body: TicketsListTab.myTickets(),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Ticket normal'), findsOneWidget);
    expect(find.text('Ticket plan'), findsNothing);
    expect(find.text('Cerrados · 0'), findsNothing);
    await tester.tap(find.byTooltip('Mantenciones programadas'));
    await tester.pumpAndSettle();
    expect(find.text('Mantenciones programadas'), findsOneWidget);
  });

  testWidgets('Home exposes the extended scheduled-maintenance shortcut on My Tickets', (tester) async {
    SharedPreferences.setMockInitialValues({});
    await tester.pumpWidget(MultiProvider(
      providers: [
        ChangeNotifierProvider<TicketsProvider>(create: (_) => _Tickets([
          _ticket(id: 'plan', tipo: 'FALLA', estado: 'EN_REVISION', programada: true),
        ])),
        ChangeNotifierProvider<AuthProvider>(create: (_) => _Auth(auth_model.User(
          id: _userId, email: '', nombre: 'Soporte', apellido: '', rol: 'SOPORTE_TECNICO',
        ))),
      ],
      child: MaterialApp(theme: AppTheme.lightTheme, home: const HomeScreen()),
    ));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Mis Tickets'));
    await tester.pumpAndSettle();
    expect(find.byType(FloatingActionButton), findsOneWidget);
    expect(find.text('Mantenciones'), findsOneWidget);
    expect(find.text('1'), findsWidgets);

    HomeScreen.prepareTicketNavigation(
      _ticket(id: 'push', tipo: 'SOLICITUD', estado: 'PENDIENTE'),
    );
    await tester.pumpAndSettle();
    expect(find.bySemanticsLabel('Solicitudes, 0 abiertas, seleccionado'), findsOneWidget);
    await tester.pump(const Duration(milliseconds: 1250));
  });

  testWidgets('Mant. segment filters ticket type MANTENCION, not the scheduled flag', (tester) async {
    await _pumpTab(tester, [
      _ticket(id: 'tipo', tipo: 'MANTENCION', estado: 'PENDIENTE'),
      _ticket(id: 'programada', tipo: 'FALLA', estado: 'EN_REVISION', programada: true),
    ]);
    expect(find.text('Ticket tipo'), findsNothing);
    expect(find.text('Ticket programada'), findsNothing);
    expect(find.text('No hay fallas abiertas'), findsOneWidget);

    await tester.tap(find.text('Mant.'));
    await tester.pumpAndSettle();
    expect(find.text('Ticket tipo'), findsOneWidget);
    expect(find.text('Ticket programada'), findsNothing);
  });

  testWidgets('a single realtime type auto-selects its segment and highlights the new card', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final tickets = _Tickets([_ticket(id: 'falla', tipo: 'FALLA', estado: 'PENDIENTE')]);
    await tester.pumpWidget(MultiProvider(
      providers: [
        ChangeNotifierProvider<TicketsProvider>.value(value: tickets),
        ChangeNotifierProvider<AuthProvider>(create: (_) => _Auth(auth_model.User(id: _userId, email: '', nombre: 'Soporte', apellido: '', rol: 'SOPORTE_TECNICO'))),
      ],
      child: MaterialApp(theme: AppTheme.lightTheme, home: const Scaffold(body: TicketsListTab.myTickets())),
    ));
    await tester.pumpAndSettle();
    tickets.emitRealtime([_ticket(id: 'solicitud-nueva', tipo: 'SOLICITUD', estado: 'PENDIENTE')]);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 250));
    expect(find.bySemanticsLabel('Solicitudes, 1 abiertas, seleccionado'), findsOneWidget);
    expect(find.text('Ticket solicitud-nueva'), findsOneWidget);
    await tester.pump(const Duration(milliseconds: 1600));
    expect(tester.takeException(), isNull);
  });

  testWidgets('search prevents realtime from taking over the selected segment', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final tickets = _Tickets([_ticket(id: 'falla', tipo: 'FALLA', estado: 'PENDIENTE')]);
    await tester.pumpWidget(MultiProvider(
      providers: [
        ChangeNotifierProvider<TicketsProvider>.value(value: tickets),
        ChangeNotifierProvider<AuthProvider>(create: (_) => _Auth(auth_model.User(id: _userId, email: '', nombre: 'Soporte', apellido: '', rol: 'SOPORTE_TECNICO'))),
      ],
      child: MaterialApp(theme: AppTheme.lightTheme, home: const Scaffold(body: TicketsListTab.myTickets())),
    ));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'algo');
    tickets.emitRealtime([_ticket(id: 'solicitud-nueva', tipo: 'SOLICITUD', estado: 'PENDIENTE')]);
    await tester.pump();
    expect(find.bySemanticsLabel('Fallas, 1 abiertas, seleccionado'), findsOneWidget);
    await tester.pump(const Duration(milliseconds: 1600));
    expect(tester.takeException(), isNull);
  });

  testWidgets('list and filters fit a 320 dp dark screen', (tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(320, 780);
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider<TicketsProvider>(create: (_) => _Tickets([])),
          ChangeNotifierProvider<AuthProvider>(create: (_) => _Auth(auth_model.User(
            id: _userId,
            email: '',
            nombre: 'Soporte',
            apellido: '',
            rol: 'SOPORTE_TECNICO',
          ))),
        ],
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: ThemeMode.dark,
          home: const Scaffold(body: TicketsListTab.myTickets()),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(find.text('Fallas'), findsOneWidget);
    expect(find.text('Solicitudes'), findsOneWidget);
  });
}
