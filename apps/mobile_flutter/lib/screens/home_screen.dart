import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/tickets_provider.dart';
import '../providers/auth_provider.dart';
import '../services/notification_service.dart';
import '../theme/app_theme.dart';
import '../widgets/mantenciones_programadas_button.dart';
import 'tabs/tickets_list_tab.dart';
import 'tabs/map_tab.dart';
import 'tabs/profile_tab.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({Key? key}) : super(key: key);

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int _currentIndex = 0;
  final PageController _pageController = PageController();
  final GlobalKey<TicketsListTabState> _misTicketsKey =
      GlobalKey<TicketsListTabState>();

  @override
  void initState() {
    super.initState();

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
    super.dispose();
  }

  void _onItemTapped(int index) {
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
                  selected: _misTicketsKey.currentState?.mostrarProgramadas ?? false,
                  onPressed: () {
                    _misTicketsKey.currentState
                        ?.alternarMantencionesProgramadas();
                    setState(() {});
                  },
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
        },
        physics: const NeverScrollableScrollPhysics(),
        children: [
          TicketsListTab(mode: TicketListMode.available),
          TicketsListTab.myTickets(key: _misTicketsKey),
          TicketsListTab(mode: TicketListMode.othersTickets),
          MapTab(),
          ProfileTab(),
        ],
      ),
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
              icon: Icon(
                Icons.assignment_outlined,
                color: palette.mutedForeground,
              ),
              selectedIcon: Icon(Icons.assignment, color: palette.foreground),
              label: 'Disponibles',
            ),
            NavigationDestination(
              icon: Icon(
                Icons.history_outlined,
                color: palette.mutedForeground,
              ),
              selectedIcon: Icon(Icons.history, color: palette.foreground),
              label: 'Mis Tickets',
            ),
            NavigationDestination(
              icon: Icon(Icons.people_outline, color: palette.mutedForeground),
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
}
