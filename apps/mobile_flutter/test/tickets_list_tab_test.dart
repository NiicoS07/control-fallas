import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:mobile_flutter/models/ticket_model.dart';
import 'package:mobile_flutter/models/user_model.dart' as auth_model;
import 'package:mobile_flutter/providers/auth_provider.dart';
import 'package:mobile_flutter/providers/tickets_provider.dart';
import 'package:mobile_flutter/providers/theme_provider.dart';
import 'package:mobile_flutter/providers/accessibility_provider.dart';
import 'package:mobile_flutter/screens/tabs/tickets_list_tab.dart';
import 'package:mobile_flutter/screens/home_screen.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/theme/app_theme.dart';
import 'package:mobile_flutter/widgets/floating_navigation_bar.dart';

const _userId = 'soporte-1';

void _ignoreTabSelection(int _) {}

Ticket _ticket({
  required String id,
  required String tipo,
  required String estado,
  bool programada = false,
  String? assignedId,
  bool unassigned = false,
  bool participates = true,
}) => Ticket.fromJson({
  'id': id,
  'titulo': 'Ticket $id',
  'estado': estado,
  'tipo': tipo,
  'prioridad': 'MEDIA',
  'fechaReporte': '2026-10-01T12:00:00.000Z',
  'asignadoA': unassigned ? null : assignedId ?? _userId,
  'asignadoANombre': unassigned || assignedId == null || assignedId == _userId ? 'Soporte' : 'Otra persona',
  'mantencionProgramada': programada,
  if (programada && participates) 'asignaciones': [{'usuarioId': _userId, 'nombre': 'Soporte'}],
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
  Future<void> Function()? onRefresh;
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
  Future<void> refreshTickets() async { await onRefresh?.call(); }
}

class _Auth extends AuthProvider {
  _Auth(this._testUser);
  final auth_model.User? _testUser;

  @override
  auth_model.User? get user => _testUser;
}

class _ProgramadasApi extends ApiService {
  @override
  Future<List<dynamic>> getMantencionesProgramadas() async => [];
}

Future<void> _pumpTab(
  WidgetTester tester,
  List<Ticket> tickets, {
  TicketListMode mode = TicketListMode.myTickets,
}) async {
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
        home: Scaffold(body: TicketsListTab(mode: mode)),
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
    await tester.tap(find.byKey(const ValueKey('tickets-filter-button')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Cerrado').last);
    await tester.tap(find.text('Aplicar'));
    await tester.pumpAndSettle();
    expect(find.text('Ningún ticket coincide con los filtros'), findsOneWidget);
    expect(find.text('Limpiar filtros'), findsOneWidget);
  });

  testWidgets('filter sheet applies status, renders removable chip, and clears filters', (tester) async {
    await _pumpTab(tester, [
      _ticket(id: 'open', tipo: 'FALLA', estado: 'PENDIENTE'),
      _ticket(id: 'closed', tipo: 'FALLA', estado: 'CERRADO'),
    ]);

    expect(find.byKey(const ValueKey('tickets-filter-button')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('tickets-filter-button')));
    await tester.pumpAndSettle();
    expect(find.text('Estado'), findsOneWidget);
    expect(find.text('Vista'), findsOneWidget);
    expect(find.text('Alcance'), findsOneWidget);
    await tester.tap(find.text('Cerrado').last);
    await tester.tap(find.text('Aplicar'));
    await tester.pumpAndSettle();
    expect(find.byType(InputChip), findsOneWidget);
    expect(find.text('Ticket closed'), findsOneWidget);

    final chip = tester.widget<InputChip>(find.byType(InputChip).first);
    chip.onDeleted!();
    await tester.pumpAndSettle();
    expect(find.byType(InputChip), findsNothing);

    await tester.tap(find.byKey(const ValueKey('tickets-filter-button')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Pendiente').last);
    await tester.tap(find.text('Limpiar'));
    await tester.pumpAndSettle();
    expect(find.byType(InputChip), findsNothing);
    expect(find.text('Ticket open'), findsOneWidget);
  });

  testWidgets('closed section follows the empty-open state and expands/collapses', (tester) async {
    await _pumpTab(tester, [
      _ticket(id: '1', tipo: 'FALLA', estado: 'CERRADO'),
      _ticket(id: '2', tipo: 'FALLA', estado: 'CANCELADO'),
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

  testWidgets('Home navigation exposes the maintenance destination and title scope selector', (tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(320, 780);
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    SharedPreferences.setMockInitialValues({});
    await tester.pumpWidget(MultiProvider(
      providers: [
        ChangeNotifierProvider<TicketsProvider>(create: (_) => _Tickets([
          _ticket(id: 'team', tipo: 'FALLA', estado: 'PENDIENTE', assignedId: 'soporte-2'),
          _ticket(id: 'mine', tipo: 'FALLA', estado: 'PENDIENTE'),
        ])),
        ChangeNotifierProvider<AuthProvider>(create: (_) => _Auth(auth_model.User(
          id: _userId, email: 'support@example.test', nombre: 'Soporte', apellido: 'Uno', rol: 'SOPORTE_TECNICO',
        ))),
      ],
      child: MaterialApp(
        theme: AppTheme.lightTheme,
        home: HomeScreen(maintenanceApi: _ProgramadasApi()),
      ),
    ));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(find.bySemanticsLabel('Tab 1 de 4, Disponibles, seleccionado'), findsOneWidget);
    expect(find.bySemanticsLabel('Tab 2 de 4, Mis tickets'), findsOneWidget);
    expect(find.bySemanticsLabel('Tab 3 de 4, Mantenciones'), findsOneWidget);
    expect(find.bySemanticsLabel('Tab 4 de 4, Mapa'), findsOneWidget);
    expect(find.text('Otros'), findsNothing);
    expect(find.text('Perfil'), findsNothing);
    expect(find.byType(FloatingActionButton), findsNothing);
    expect(find.byTooltip('Recargar'), findsNothing);

    await tester.tap(find.bySemanticsLabel('Tab 2 de 4, Mis tickets'));
    await tester.pumpAndSettle();
    expect(find.text('Mis tickets'), findsWidgets);
    await tester.tap(find.byKey(const ValueKey('tickets-filter-button')));
    await tester.pumpAndSettle();
    await tester.tap(find.textContaining('Del equipo ·'));
    await tester.tap(find.text('Aplicar'));
    await tester.pumpAndSettle();
    expect(find.text('Mis tickets'), findsWidgets);
    expect(find.text('Del equipo'), findsOneWidget);
    expect(find.text('Ticket team'), findsOneWidget);
    expect(find.text('Tomó Otra persona'), findsOneWidget);

    HomeScreen.prepareTicketNavigation(
      _ticket(id: 'push', tipo: 'SOLICITUD', estado: 'PENDIENTE', assignedId: 'soporte-2'),
    );
    await tester.pumpAndSettle();
    expect(find.bySemanticsLabel('Solicitudes, 0 abiertas, seleccionado'), findsOneWidget);
    await tester.pump(const Duration(milliseconds: 1250));
  });

  testWidgets('el tema elegido se conserva al cambiar entre pestañas en claro y oscuro', (tester) async {
    SharedPreferences.setMockInitialValues({});
    for (final mode in [ThemeMode.light, ThemeMode.dark]) {
      await tester.pumpWidget(MultiProvider(
        providers: [
          ChangeNotifierProvider<TicketsProvider>(create: (_) => _Tickets([
            _ticket(id: 'd1', tipo: 'FALLA', estado: 'PENDIENTE'),
          ])),
          ChangeNotifierProvider<AuthProvider>(create: (_) => _Auth(auth_model.User(
            id: _userId, email: '', nombre: 'Soporte', apellido: '', rol: 'SOPORTE_TECNICO',
          ))),
        ],
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: mode,
          home: HomeScreen(maintenanceApi: _ProgramadasApi()),
        ),
      ));
      await tester.pump(const Duration(milliseconds: 250));
      final palette = mode == ThemeMode.dark ? AppTheme.darkPalette : AppTheme.lightPalette;
      expect(tester.widget<Scaffold>(find.byType(Scaffold).first).backgroundColor, palette.background);
      await tester.tap(find.bySemanticsLabel('Tab 2 de 4, Mis tickets'));
      await tester.pump(const Duration(milliseconds: 250));
      expect(tester.widget<Scaffold>(find.byType(Scaffold).first).backgroundColor, palette.background);
      expect(find.text('Mis tickets'), findsWidgets);
      await tester.tap(find.bySemanticsLabel('Tab 1 de 4, Disponibles'));
      await tester.pump(const Duration(milliseconds: 250));
      expect(tester.widget<Scaffold>(find.byType(Scaffold).first).backgroundColor, palette.background);
      await tester.tap(find.bySemanticsLabel('Tab 3 de 4, Mantenciones'));
      await tester.pump(const Duration(milliseconds: 250));
      expect(tester.widget<Scaffold>(find.byType(Scaffold).first).backgroundColor, palette.background);
      await tester.tap(find.bySemanticsLabel('Tab 4 de 4, Mapa'));
      await tester.pump(const Duration(milliseconds: 250));
      expect(tester.takeException(), isNull);
      expect(tester.widget<Scaffold>(find.byType(Scaffold).first).backgroundColor, palette.background);
    }
    expect(AppTheme.lightTheme.appBarTheme.systemOverlayStyle?.statusBarIconBrightness, Brightness.dark);
    expect(AppTheme.darkTheme.appBarTheme.systemOverlayStyle?.statusBarIconBrightness, Brightness.light);
  });

  testWidgets('tarjetas D1 usan las superficies del modo claro y oscuro', (tester) async {
    SharedPreferences.setMockInitialValues({});
    for (final mode in [ThemeMode.light, ThemeMode.dark]) {
      await tester.pumpWidget(MultiProvider(
        providers: [
          ChangeNotifierProvider<TicketsProvider>(create: (_) => _Tickets([
            _ticket(id: 'd1', tipo: 'FALLA', estado: 'PENDIENTE'),
          ])),
          ChangeNotifierProvider<AuthProvider>(create: (_) => _Auth(auth_model.User(
            id: _userId, email: '', nombre: 'Soporte', apellido: '', rol: 'SOPORTE_TECNICO',
          ))),
        ],
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: mode,
          home: const Scaffold(body: TicketsListTab.myTickets()),
        ),
      ));
      await tester.pumpAndSettle();
      final palette = mode == ThemeMode.dark ? AppTheme.darkPalette : AppTheme.lightPalette;
      final card = tester.widget<Card>(find.ancestor(of: find.text('Ticket d1'), matching: find.byType(Card)).first);
      expect(card.color, palette.card);
      expect((card.shape as RoundedRectangleBorder).borderRadius, BorderRadius.circular(24));
    }
  });

  testWidgets('novelty badges appear on an unseen scope and clear when entered', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final tickets = _Tickets([]);
    await tester.pumpWidget(MultiProvider(
      providers: [
        ChangeNotifierProvider<TicketsProvider>.value(value: tickets),
        ChangeNotifierProvider<AuthProvider>(create: (_) => _Auth(auth_model.User(
          id: _userId, email: '', nombre: 'Soporte', apellido: 'Uno', rol: 'SOPORTE_TECNICO',
        ))),
      ],
      child: MaterialApp(theme: AppTheme.lightTheme, home: HomeScreen(maintenanceApi: _ProgramadasApi())),
    ));
    await tester.pumpAndSettle();
    tickets.emitRealtime([
      _ticket(id: 'mine-new', tipo: 'FALLA', estado: 'PENDIENTE'),
      _ticket(id: 'team-new', tipo: 'SOLICITUD', estado: 'PENDIENTE', assignedId: 'soporte-2'),
    ]);
    await tester.pump();
    await tester.pump();

    var nav = tester.widget<FloatingNavigationBar>(find.byType(FloatingNavigationBar));
    expect(nav.items[1].badgeCount, 1);
    await tester.tap(find.bySemanticsLabel('Tab 2 de 4, Mis tickets, 1 novedades'));
    await tester.pumpAndSettle();
    nav = tester.widget<FloatingNavigationBar>(find.byType(FloatingNavigationBar));
    expect(nav.items[1].badgeCount, 0);

    await tester.tap(find.byKey(const ValueKey('tickets-filter-button')));
    await tester.pumpAndSettle();
    await tester.tap(find.textContaining('Del equipo ·'));
    await tester.tap(find.text('Aplicar'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Solicitudes'));
    await tester.pumpAndSettle();
    expect(find.text('Ticket team-new'), findsOneWidget);
    expect(find.text('Tomó Otra persona'), findsOneWidget);
  });

  testWidgets('avatar menu offers profile, settings and confirmed logout', (tester) async {
    SharedPreferences.setMockInitialValues({});
    await tester.pumpWidget(MultiProvider(
      providers: [
        ChangeNotifierProvider<TicketsProvider>(create: (_) => _Tickets([])),
        ChangeNotifierProvider<AuthProvider>(create: (_) => _Auth(auth_model.User(
          id: _userId, email: 'support@example.test', nombre: 'Soporte', apellido: 'Uno', rol: 'SOPORTE_TECNICO',
        ))),
        ChangeNotifierProvider<ThemeProvider>(create: (_) => ThemeProvider()),
        ChangeNotifierProvider<AccessibilityProvider>(create: (_) => AccessibilityProvider()),
      ],
      child: MaterialApp(theme: AppTheme.lightTheme, home: HomeScreen(maintenanceApi: _ProgramadasApi())),
    ));
    await tester.pumpAndSettle();
    expect(find.byTooltip('Cuenta'), findsOneWidget);
    expect(find.bySemanticsLabel('Cuenta y ajustes'), findsOneWidget);
    expect(find.byIcon(Icons.account_circle_outlined), findsOneWidget);
    await tester.tap(find.byTooltip('Cuenta'));
    await tester.pumpAndSettle();
    expect(find.text('Soporte Uno'), findsOneWidget);
    expect(find.text('support@example.test'), findsOneWidget);
    expect(find.text('Mi perfil'), findsOneWidget);
    expect(find.text('Ajustes y servidor'), findsOneWidget);
    expect(find.text('Cerrar sesión'), findsOneWidget);
    await tester.tap(find.text('Mi perfil'));
    await tester.pumpAndSettle();
    expect(find.text('Mi perfil'), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Cuenta'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Ajustes y servidor'));
    await tester.pumpAndSettle();
    expect(find.text('Configuración'), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Cuenta'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Cerrar sesión'));
    await tester.pumpAndSettle();
    expect(find.text('¿Cerrar sesión?'), findsOneWidget);
    await tester.tap(find.text('Cancelar'));
    await tester.pumpAndSettle();
  });

  testWidgets('la navegación mantiene las cuatro secciones aunque falte el rol', (tester) async {
    SharedPreferences.setMockInitialValues({});
    await tester.pumpWidget(MultiProvider(
      providers: [
        ChangeNotifierProvider<TicketsProvider>(create: (_) => _Tickets([])),
        ChangeNotifierProvider<AuthProvider>(create: (_) => _Auth(null)),
      ],
      child: MaterialApp(theme: AppTheme.lightTheme, home: HomeScreen(maintenanceApi: _ProgramadasApi())),
    ));
    await tester.pumpAndSettle();
    final navigationBar = tester.widget<FloatingNavigationBar>(find.byType(FloatingNavigationBar));
    expect(navigationBar.items, hasLength(4));
    expect(find.bySemanticsLabel('Tab 3 de 4, Mantenciones'), findsOneWidget);
    expect(find.bySemanticsLabel('Tab 4 de 4, Mapa'), findsOneWidget);
  });

  testWidgets('floating navigation fits 320 dp and keeps tab semantics', (tester) async {
    tester.view.physicalSize = const Size(320, 720);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: const SizedBox.expand(),
        bottomNavigationBar: const FloatingNavigationBar(
          selectedIndex: 1,
          onSelected: _ignoreTabSelection,
          items: [
            FloatingNavigationItem(icon: Icons.assignment_outlined, selectedIcon: Icons.assignment, label: 'Disponibles'),
            FloatingNavigationItem(icon: Icons.history_outlined, selectedIcon: Icons.history, label: 'Mis tickets', badgeCount: 3),
            FloatingNavigationItem(icon: Icons.event_note_outlined, selectedIcon: Icons.event_note, label: 'Mantenciones'),
            FloatingNavigationItem(icon: Icons.map_outlined, selectedIcon: Icons.map, label: 'Mapa'),
          ],
        ),
      ),
    ));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(find.bySemanticsLabel('Tab 2 de 4, Mis tickets, 3 novedades, seleccionado'), findsOneWidget);
  });

  testWidgets('Disponibles permite deslizar para actualizar cuando está vacío', (tester) async {
    var refreshCount = 0;
    final tickets = _Tickets([]);
    tickets.onRefresh = () async { refreshCount++; };
    SharedPreferences.setMockInitialValues({});
    await tester.pumpWidget(MultiProvider(
      providers: [
        ChangeNotifierProvider<TicketsProvider>.value(value: tickets),
        ChangeNotifierProvider<AuthProvider>(create: (_) => _Auth(auth_model.User(
          id: _userId, email: '', nombre: 'Soporte', apellido: '', rol: 'SOPORTE_TECNICO',
        ))),
      ],
      child: MaterialApp(theme: AppTheme.lightTheme, home: const Scaffold(body: TicketsListTab.available())),
    ));
    await tester.pumpAndSettle();
    expect(find.byType(RefreshIndicator), findsOneWidget);
    expect(find.text('No hay fallas abiertas'), findsOneWidget);
    await tester.drag(find.byType(ListView).last, const Offset(0, 220));
    await tester.pumpAndSettle();
    expect(refreshCount, 1);
  });

  testWidgets('Fallas segment includes MANTENCION ticket type but excludes scheduled tickets', (tester) async {
    await _pumpTab(tester, [
      _ticket(id: 'tipo', tipo: 'MANTENCION', estado: 'PENDIENTE'),
      _ticket(id: 'programada', tipo: 'FALLA', estado: 'EN_REVISION', programada: true),
    ]);
    expect(find.text('Ticket tipo'), findsOneWidget);
    expect(find.text('Ticket programada'), findsNothing);
    expect(find.text('Mant.'), findsNothing);
  });

  testWidgets('available counts and cards share scope and category predicates', (tester) async {
    await _pumpTab(tester, [
      _ticket(id: 'falla', tipo: 'FALLA', estado: 'PENDIENTE', unassigned: true),
      _ticket(id: 'solicitud', tipo: 'SOLICITUD', estado: 'PENDIENTE', unassigned: true),
      _ticket(id: 'mantencion-no-programada', tipo: 'MANTENCION', estado: 'PENDIENTE', unassigned: true),
      _ticket(id: 'programada', tipo: 'FALLA', estado: 'PENDIENTE', programada: true, unassigned: true),
    ], mode: TicketListMode.available);

    expect(find.bySemanticsLabel('Fallas, 2 abiertas, seleccionado'), findsOneWidget);
    expect(find.text('Ticket falla'), findsOneWidget);
    expect(find.text('Ticket mantencion-no-programada'), findsOneWidget);
    expect(find.text('Ticket programada'), findsNothing);

    await tester.tap(find.text('Solicitudes'));
    await tester.pumpAndSettle();
    expect(find.bySemanticsLabel('Solicitudes, 1 abiertas, seleccionado'), findsOneWidget);
    expect(find.text('Ticket solicitud'), findsOneWidget);
    expect(find.text('Ticket programada'), findsNothing);
  });

  testWidgets('programmed available maintenance is excluded from tickets and counted on Mantenciones', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final tickets = _Tickets([]);
    await tester.pumpWidget(MultiProvider(
      providers: [
        ChangeNotifierProvider<TicketsProvider>.value(value: tickets),
        ChangeNotifierProvider<AuthProvider>(create: (_) => _Auth(auth_model.User(
          id: _userId, email: '', nombre: 'Soporte', apellido: 'Uno', rol: 'SOPORTE_TECNICO',
        ))),
      ],
      child: MaterialApp(theme: AppTheme.lightTheme, home: HomeScreen(maintenanceApi: _ProgramadasApi())),
    ));
    await tester.pumpAndSettle();
    tickets.emitRealtime([
      _ticket(id: 'programada-disponible', tipo: 'FALLA', estado: 'PENDIENTE', programada: true, unassigned: true, participates: false),
    ]);
    await tester.pump();
    await tester.pump();

    expect(find.bySemanticsLabel('Fallas, 0 abiertas, seleccionado'), findsOneWidget);
    expect(find.text('No hay fallas abiertas'), findsOneWidget);
    final navigationBar = tester.widget<FloatingNavigationBar>(find.byType(FloatingNavigationBar));
    expect(navigationBar.items[2].badgeCount, 1);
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
    expect(find.bySemanticsLabel('Fallas, 0 abiertas, seleccionado'), findsOneWidget);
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
