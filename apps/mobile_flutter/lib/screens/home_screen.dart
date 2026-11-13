import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/tickets_provider.dart';
import '../providers/auth_provider.dart';
import '../models/ticket_model.dart';
import '../services/notification_service.dart';
import '../theme/app_theme.dart';
import '../widgets/mantenciones_programadas_button.dart';
import '../utils/ticket_novelty_store.dart';
import 'tabs/tickets_list_tab.dart';
import 'tabs/map_tab.dart';
import 'tabs/profile_tab.dart';
import 'mantenciones_programadas_screen.dart';

class HomeScreen extends StatefulWidget {
  static void Function(Ticket ticket)? ticketNavigationHandler;

  static void prepareTicketNavigation(Ticket ticket) {
    ticketNavigationHandler?.call(ticket);
  }

  const HomeScreen({Key? key}) : super(key: key);

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int _currentIndex = 0;
  final GlobalKey<TicketsListTabState> _availableKey = GlobalKey<TicketsListTabState>();
  final GlobalKey<TicketsListTabState> _mineKey = GlobalKey<TicketsListTabState>();
  final GlobalKey<TicketsListTabState> _othersKey = GlobalKey<TicketsListTabState>();
  final PageController _pageController = PageController();
  final TicketNoveltyStore _novelties = TicketNoveltyStore();
  int _lastRealtimeSequence = 0;

  @override
  void initState() {
    super.initState();
    _novelties.addListener(_onNoveltyChanged);
    HomeScreen.ticketNavigationHandler = _prepareTicketNavigation;

    // Procesar mensaje pendiente si la app se abrió desde una notificación
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      final ticketsProvider = Provider.of<TicketsProvider>(
        context,
        listen: false,
      );
      await NotificationService().processPendingMessage();

      // Cargar snapshot inicial; realtime_service gobierna Socket/rest_only.
      ticketsProvider.loadTickets();
    });
  }

  @override
  void dispose() {
    _pageController.dispose();
    if (HomeScreen.ticketNavigationHandler == _prepareTicketNavigation) {
      HomeScreen.ticketNavigationHandler = null;
    }
    _novelties.removeListener(_onNoveltyChanged);
    _novelties.dispose();
    super.dispose();
  }

  void _prepareTicketNavigation(Ticket ticket) {
    final userId = context.read<AuthProvider>().user?.id;
    final tab = ticket.asignado == null ? 0 : ticket.asignado!.id == userId ? 1 : 2;
    setState(() => _currentIndex = tab);
    _pageController.jumpToPage(tab);
    final state = switch (tab) {
      0 => _availableKey.currentState,
      1 => _mineKey.currentState,
      _ => _othersKey.currentState,
    };
    if (state != null) {
      state.selectTicket(ticket);
    } else {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        final target = switch (tab) {
          0 => _availableKey.currentState,
          1 => _mineKey.currentState,
          _ => _othersKey.currentState,
        };
        target?.selectTicket(ticket);
      });
    }
    _novelties.clear(tab);
  }

  void _onNoveltyChanged() {
    if (mounted) setState(() {});
  }

  void _recordRealtimeNovelties(TicketsProvider provider, String? userId) {
    if (provider.realtimeSequence == _lastRealtimeSequence) return;
    _lastRealtimeSequence = provider.realtimeSequence;
    final additions = List.of(provider.realtimeAddedTickets);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      for (final ticket in additions) {
        if (ticket.mantencionProgramada || {'REPARADO', 'CERRADO', 'CANCELADO'}.contains(ticket.estado)) continue;
        if (ticket.asignado == null && ticket.estado != 'PENDIENTE') continue;
        final tab = ticket.asignado == null ? 0 : ticket.asignado!.id == userId ? 1 : 2;
        final segment = ticket.tipo == 'SOLICITUD' ? 'solicitudes' : ticket.tipo == 'MANTENCION' ? 'mantenciones' : 'fallas';
        final visibleState = switch (tab) {
          0 => _availableKey.currentState,
          1 => _mineKey.currentState,
          _ => _othersKey.currentState,
        };
        final isVisible = _currentIndex == tab && visibleState?.isViewingSegment(segment) == true;
        if (!isVisible) _novelties.add(id: ticket.id, tab: tab, segment: segment);
      }
    });
  }

  void _onItemTapped(int index) {
    if (index < 3) _novelties.clear(index);
    setState(() {
      _currentIndex = index;
    });
    _pageController.animateToPage(
      index,
      duration: const Duration(milliseconds: 200),
      curve: Curves.easeInOut,
    );
  }

  String _getAppBarTitle() {
    switch (_currentIndex) {
      case 0:
        return 'Tickets Disponibles';
      case 1:
        return 'Mis Tickets';
      case 2:
        return 'Otros Tickets';
      case 3:
        return 'Mapa de Laboratorios';
      case 4:
        return 'Mi Perfil';
      default:
        return 'Control de Fallas';
    }
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final ticketsProvider = context.watch<TicketsProvider>();
    final currentUserId = context.select<AuthProvider, String?>((provider) => provider.user?.id);
    _recordRealtimeNovelties(ticketsProvider, currentUserId);
    final textTheme = Theme.of(context).textTheme;

    return Scaffold(
      backgroundColor: palette.background,
      appBar: AppBar(
        backgroundColor: palette.background,
        surfaceTintColor: Colors.transparent,
        title: Text(
          _getAppBarTitle(),
          style: textTheme.titleLarge?.copyWith(
            fontWeight: FontWeight.bold,
            color: palette.foreground,
            letterSpacing: -0.5,
          ),
        ),
        actions: [
          if (_currentIndex == 0 || _currentIndex == 1 || _currentIndex == 2)
            Consumer<TicketsProvider>(
              builder: (context, ticketsProvider, _) {
                return IconButton(
                  icon: Icon(Icons.refresh, color: palette.mutedForeground),
                  onPressed: () => ticketsProvider.refreshTickets(),
                  tooltip: 'Recargar',
                );
              },
            ),
          if (_currentIndex == 1)
            Consumer2<TicketsProvider, AuthProvider>(
              builder: (context, ticketsProvider, authProvider, _) {
                final userId = authProvider.user?.id;
                final pendientes = userId == null ||
                        (ticketsProvider.isLoading && !ticketsProvider.hasCache)
                    ? null
                    : ticketsProvider.tickets.where((ticket) {
                        return ticket.mantencionProgramada &&
                            ticket.participa(userId) &&
                            !{'REPARADO', 'CERRADO', 'CANCELADO'}
                                .contains(ticket.estado);
                      }).length;
                return MantencionesProgramadasButton(
                  pendientes: pendientes,
                  onPressed: () => Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => const MantencionesProgramadasScreen(),
                    ),
                  ),
                );
              },
            ),
        ],
      ),
      body: PageView(
        controller: _pageController,
        onPageChanged: (index) {
          setState(() {
            _currentIndex = index;
          });
          if (index < 3) _novelties.clear(index);
        },
        physics: const NeverScrollableScrollPhysics(),
        children: [
          TicketsListTab(key: _availableKey, mode: TicketListMode.available, novelties: _novelties),
          TicketsListTab.myTickets(key: _mineKey, novelties: _novelties),
          TicketsListTab(key: _othersKey, mode: TicketListMode.othersTickets, novelties: _novelties),
          MapTab(),
          ProfileTab(),
        ],
      ),
      floatingActionButton: _currentIndex == 1
          ? Consumer2<TicketsProvider, AuthProvider>(
              builder: (context, tickets, auth, _) {
                final userId = auth.user?.id;
                final count = userId == null
                    ? null
                    : tickets.tickets.where((ticket) =>
                        ticket.mantencionProgramada && ticket.participa(userId) &&
                        !{'REPARADO', 'CERRADO', 'CANCELADO'}.contains(ticket.estado)).length;
                return FloatingActionButton.extended(
                  heroTag: 'mantenciones-programadas-fab',
                  onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(
                    builder: (_) => const MantencionesProgramadasScreen(),
                  )),
                  icon: const Icon(Icons.event_note_outlined),
                  label: Row(mainAxisSize: MainAxisSize.min, children: [
                    const Text('Mantenciones'),
                    if (count != null && count > 0) ...[
                      const SizedBox(width: 8),
                      Badge(label: Text('$count')),
                    ],
                  ]),
                );
              },
            )
          : null,
      bottomNavigationBar: Container(
        decoration: BoxDecoration(
          border: Border(top: BorderSide(color: palette.border, width: 1)),
        ),
        child: NavigationBar(
          backgroundColor: palette.background,
          indicatorColor: palette.secondary,
          surfaceTintColor: Colors.transparent,
          selectedIndex: _currentIndex,
          onDestinationSelected: _onItemTapped,
          height: 65,
          labelBehavior: NavigationDestinationLabelBehavior.alwaysShow,
          destinations: [
            NavigationDestination(
              icon: _tabIcon(Icons.assignment_outlined, 0, palette),
              selectedIcon: Icon(Icons.assignment, color: palette.foreground),
              label: 'Disponibles',
            ),
            NavigationDestination(
              icon: _tabIcon(Icons.history_outlined, 1, palette),
              selectedIcon: Icon(Icons.history, color: palette.foreground),
              label: 'Mis Tickets',
            ),
            NavigationDestination(
              icon: _tabIcon(Icons.people_outline, 2, palette),
              selectedIcon: Icon(Icons.people, color: palette.foreground),
              label: 'Otros',
            ),
            NavigationDestination(
              icon: Icon(Icons.map_outlined, color: palette.mutedForeground),
              selectedIcon: Icon(Icons.map, color: palette.foreground),
              label: 'Mapa',
            ),
            NavigationDestination(
              icon: Icon(Icons.person_outline, color: palette.mutedForeground),
              selectedIcon: Icon(Icons.person, color: palette.foreground),
              label: 'Perfil',
            ),
          ],
        ),
      ),
    );
  }

  Widget _tabIcon(IconData icon, int tab, AppColorPalette palette) {
    final count = _novelties.count(tab, 'fallas') +
        _novelties.count(tab, 'solicitudes') +
        _novelties.count(tab, 'mantenciones');
    return Badge(
      isLabelVisible: count > 0,
      label: Text(count > 9 ? '9+' : '$count'),
      child: Icon(icon, color: palette.mutedForeground),
    );
  }

}
