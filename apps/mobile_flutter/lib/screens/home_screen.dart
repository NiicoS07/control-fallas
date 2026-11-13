import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/ticket_model.dart';
import '../services/api_service.dart';
import '../providers/auth_provider.dart';
import '../providers/tickets_provider.dart';
import '../screens/settings_screen.dart';
import '../services/notification_service.dart';
import '../theme/app_theme.dart';
import '../utils/ticket_novelty_store.dart';
import '../utils/ticket_list_predicates.dart';
import 'mantenciones_programadas_screen.dart';
import 'tabs/map_tab.dart';
import 'tabs/profile_tab.dart';
import 'tabs/tickets_list_tab.dart';

class HomeScreen extends StatefulWidget {
  final ApiService? maintenanceApi;

  static void Function(Ticket ticket)? ticketNavigationHandler;

  static void prepareTicketNavigation(Ticket ticket) {
    ticketNavigationHandler?.call(ticket);
  }

  const HomeScreen({Key? key, this.maintenanceApi}) : super(key: key);

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

enum _HomeDestination { available, tickets, maintenance, map }
enum _TicketScope { mine, team }
enum _AvatarAction { profile, settings, logout }

class _HomeScreenState extends State<HomeScreen> {
  int _currentIndex = 0;
  bool _teamScope = false;
  final GlobalKey<TicketsListTabState> _availableKey = GlobalKey<TicketsListTabState>();
  final GlobalKey<TicketsListTabState> _mineKey = GlobalKey<TicketsListTabState>();
  final PageController _pageController = PageController();
  final TicketNoveltyStore _novelties = TicketNoveltyStore();
  int _lastRealtimeSequence = 0;

  // The previous calendar shortcut was visible to every authenticated role.
  // Keep that visibility for teachers and other account types too.
  List<_HomeDestination> _destinationsFor() {
    // The previous calendar shortcut was not role-gated. Keep the same access
    // for every account while placing it in the main navigation.
    return const [
      _HomeDestination.available,
      _HomeDestination.tickets,
      _HomeDestination.maintenance,
      _HomeDestination.map,
    ];
  }

  @override
  void initState() {
    super.initState();
    _novelties.addListener(_onNoveltyChanged);
    HomeScreen.ticketNavigationHandler = _prepareTicketNavigation;
    NotificationService().setTicketNavigationCallback(HomeScreen.prepareTicketNavigation);
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      final ticketsProvider = Provider.of<TicketsProvider>(context, listen: false);
      await NotificationService().processPendingMessage();
      ticketsProvider.loadTickets();
    });
  }

  @override
  void dispose() {
    _pageController.dispose();
    if (HomeScreen.ticketNavigationHandler == _prepareTicketNavigation) {
      HomeScreen.ticketNavigationHandler = null;
    }
    NotificationService().clearTicketNavigationCallback();
    _novelties.removeListener(_onNoveltyChanged);
    _novelties.dispose();
    super.dispose();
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
        if (!TicketListPredicates.isOpen(ticket)) continue;
        if (TicketListPredicates.isScheduledMaintenance(ticket)) {
          final isVisible = _currentIndex ==
              _destinationsFor().indexOf(_HomeDestination.maintenance);
          if (!isVisible) {
            _novelties.add(id: ticket.id, tab: 2, segment: 'programadas');
          }
          continue;
        }
        final scope = ticket.asignado == null
            ? TicketListScope.available
            : ticket.asignado!.id == userId
                ? TicketListScope.mine
                : TicketListScope.team;
        if (!TicketListPredicates.matchesScope(
          ticket,
          scope: scope,
          userId: userId,
        )) {
          continue;
        }
        final isMine = scope == TicketListScope.mine;
        final isAvailable = scope == TicketListScope.available;
        final segment = TicketListPredicates.categorySegment(
          ticket,
          team: scope == TicketListScope.team,
        );
        final tab = isAvailable ? 0 : 1;
        final visibleState = isAvailable
            ? _availableKey.currentState
            : _mineKey.currentState;
        final scopeVisible = isAvailable
            ? _currentIndex == 0
            : _currentIndex == 1 && _teamScope == !isMine;
        final isVisible = scopeVisible &&
            visibleState?.isViewingSegment(
                  TicketListPredicates.categorySegment(ticket),
                ) ==
                true;
        if (!isVisible) _novelties.add(id: ticket.id, tab: tab, segment: segment);
      }
    });
  }

  void _clearVisibleScope(_HomeDestination destination) {
    switch (destination) {
      case _HomeDestination.available:
        final segment = _availableKey.currentState?.currentNoveltySegment ?? 'fallas';
        _novelties.clear(0, segment);
        break;
      case _HomeDestination.tickets:
        final prefix = _teamScope ? 'team-' : '';
        _novelties
          ..clear(1, '${prefix}fallas')
          ..clear(1, '${prefix}solicitudes');
        break;
      case _HomeDestination.maintenance:
        _novelties.clear(2, 'programadas');
        break;
      case _HomeDestination.map:
        break;
    }
  }

  void _onItemTapped(int index) {
    final target = _destinationsFor()[index];
    _clearVisibleScope(target);
    setState(() => _currentIndex = index);
    _pageController.animateToPage(
      index,
      duration: Duration(milliseconds: MediaQuery.disableAnimationsOf(context) ? 0 : 200),
      curve: Curves.easeOutCubic,
    );
  }

  void _prepareTicketNavigation(Ticket ticket) {
    final userId = context.read<AuthProvider>().user?.id;
    final destination = ticket.mantencionProgramada
        ? _HomeDestination.maintenance
        : ticket.asignado == null
            ? _HomeDestination.available
            : _HomeDestination.tickets;
    _teamScope = !ticket.mantencionProgramada &&
        ticket.asignado != null && ticket.asignado!.id != userId;
    final index = _destinationsFor()
        .indexOf(destination);
    if (index < 0) return;
    setState(() => _currentIndex = index);
    _pageController.jumpToPage(index);
    final segment = TicketListPredicates.categorySegment(ticket);
    if (destination == _HomeDestination.available) {
      _novelties.clear(0, segment);
    } else if (destination == _HomeDestination.tickets) {
      _novelties.clear(1, _teamScope ? 'team-$segment' : segment);
    } else {
      _novelties.clear(2, 'programadas');
    }
    if (destination == _HomeDestination.tickets || destination == _HomeDestination.available) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) {
          if (destination == _HomeDestination.tickets) {
            _mineKey.currentState?.selectTicket(ticket);
          } else {
            _availableKey.currentState?.selectTicket(ticket);
          }
        }
      });
    }
  }

  void _changeTicketScope(_TicketScope scope) {
    final team = scope == _TicketScope.team;
    if (_teamScope == team) return;
    _mineKey.currentState?.clearCurrentScopeNovelty(team: team);
    setState(() => _teamScope = team);
  }

  Future<void> _openAvatarMenu() async {
    final user = context.read<AuthProvider>().user;
    if (user == null) return;
    final action = await showModalBottomSheet<_AvatarAction>(
      context: context,
      showDragHandle: true,
      backgroundColor: context.palette.background,
      builder: (sheetContext) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Row(
                children: [
                  _UserAvatar(userName: user.nombre, surname: user.apellido, size: 48),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(user.fullName.trim(), style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
                        Text(user.email, style: Theme.of(context).textTheme.bodySmall?.copyWith(color: context.palette.mutedForeground)),
                        Text(user.rol.replaceAll('_', ' '), style: Theme.of(context).textTheme.bodySmall?.copyWith(color: context.palette.mutedForeground)),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              _AvatarMenuItem(icon: Icons.person_outline, label: 'Mi perfil', onTap: () => Navigator.pop(sheetContext, _AvatarAction.profile)),
              _AvatarMenuItem(icon: Icons.settings_outlined, label: 'Ajustes y servidor', onTap: () => Navigator.pop(sheetContext, _AvatarAction.settings)),
              _AvatarMenuItem(icon: Icons.logout, label: 'Cerrar sesión', danger: true, onTap: () => Navigator.pop(sheetContext, _AvatarAction.logout)),
            ],
          ),
        ),
      ),
    );
    if (!mounted || action == null) return;
    switch (action) {
      case _AvatarAction.profile:
        await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const ProfileTab()));
      case _AvatarAction.settings:
        await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const SettingsScreen()));
      case _AvatarAction.logout:
        await _confirmLogout();
    }
  }

  Future<void> _confirmLogout() async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('¿Cerrar sesión?'),
        content: const Text('Tendrás que volver a iniciar sesión para continuar.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dialogContext, false), child: const Text('Cancelar')),
          FilledButton.tonal(onPressed: () => Navigator.pop(dialogContext, true), child: const Text('Cerrar sesión')),
        ],
      ),
    );
    if (confirm != true || !mounted) return;
    context.read<TicketsProvider>().clearCache();
    await context.read<AuthProvider>().logout();
  }

  Widget _ticketScopeTitle(TicketsProvider provider, String? userId) {
    final myCount = TicketListPredicates.countOpen(
      provider.tickets,
      scope: TicketListScope.mine,
      userId: userId,
    );
    final teamCount = TicketListPredicates.countOpen(
      provider.tickets,
      scope: TicketListScope.team,
      userId: userId,
    );
    final teamNovelty = _novelties.count(1, 'team-fallas') +
        _novelties.count(1, 'team-solicitudes');
    final label = _teamScope ? 'Tickets del equipo' : 'Mis tickets';
    return PopupMenuButton<_TicketScope>(
        tooltip: 'Cambiar vista, $label',
        position: PopupMenuPosition.under,
        popUpAnimationStyle: AnimationStyle(
          duration: Duration(milliseconds: MediaQuery.disableAnimationsOf(context) ? 0 : 170),
          reverseDuration: Duration(milliseconds: MediaQuery.disableAnimationsOf(context) ? 0 : 150),
        ),
        onSelected: _changeTicketScope,
        itemBuilder: (context) => [
          PopupMenuItem(
            value: _TicketScope.mine,
            child: Semantics(selected: !_teamScope, label: 'Mis tickets, $myCount', child: Row(children: [Expanded(child: Text('Mis tickets ($myCount)', maxLines: 1, overflow: TextOverflow.ellipsis)), if (!_teamScope) const Icon(Icons.check, size: 18)])),
          ),
          PopupMenuItem(
            value: _TicketScope.team,
            child: Semantics(selected: _teamScope, label: 'Tickets del equipo, $teamCount', child: Row(children: [Expanded(child: Text('Tickets del equipo ($teamCount)', maxLines: 1, overflow: TextOverflow.ellipsis)), if (teamNovelty > 0) ...[const SizedBox(width: 6), Badge(label: Text(teamNovelty > 9 ? '9+' : '$teamNovelty'))], if (_teamScope) const Icon(Icons.check, size: 18)])),
          ),
        ],
        child: Semantics(
          button: true,
          container: true,
          label: 'Cambiar vista, $label',
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            Flexible(child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis)),
            const SizedBox(width: 4),
            const Icon(Icons.expand_more, size: 20),
            if (teamNovelty > 0 && !_teamScope) ...[
              const SizedBox(width: 2),
              Badge(smallSize: 8, child: const SizedBox(width: 4, height: 4)),
            ],
          ]),
        ),
      );
  }

  List<Widget> _pageChildren(List<_HomeDestination> destinations) => destinations.map((destination) {
    switch (destination) {
      case _HomeDestination.available:
        return TicketsListTab(key: _availableKey, mode: TicketListMode.available, novelties: _novelties);
      case _HomeDestination.tickets:
        return TicketsListTab(key: _mineKey, mode: _teamScope ? TicketListMode.teamTickets : TicketListMode.myTickets, novelties: _novelties);
      case _HomeDestination.maintenance:
        return MantencionesProgramadasScreen(
          embedded: true,
          novelties: _novelties,
          api: widget.maintenanceApi,
        );
      case _HomeDestination.map:
        return const MapTab();
    }
  }).toList();

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final auth = context.watch<AuthProvider>();
    final ticketsProvider = context.watch<TicketsProvider>();
    _recordRealtimeNovelties(ticketsProvider, auth.user?.id);
    final destinations = _destinationsFor();
    if (_currentIndex >= destinations.length) _currentIndex = destinations.length - 1;
    final current = destinations[_currentIndex];
    final textTheme = Theme.of(context).textTheme;
    final title = switch (current) {
      _HomeDestination.available => 'Disponibles',
      _HomeDestination.tickets => null,
      _HomeDestination.maintenance => 'Mantenciones',
      _HomeDestination.map => 'Mapa de laboratorios',
    };

    return Scaffold(
      backgroundColor: palette.background,
      appBar: AppBar(
        backgroundColor: palette.background,
        surfaceTintColor: Colors.transparent,
        title: current == _HomeDestination.tickets
            ? _ticketScopeTitle(ticketsProvider, auth.user?.id)
            : Text(title ?? '', style: textTheme.titleLarge?.copyWith(fontWeight: FontWeight.bold, color: palette.foreground, letterSpacing: -0.5)),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 12),
            child: IconButton(
              tooltip: 'Perfil, ${auth.user?.fullName ?? 'Usuario'}',
              onPressed: _openAvatarMenu,
              icon: _UserAvatar(
                userName: auth.user?.nombre ?? 'U',
                surname: auth.user?.apellido ?? '',
                size: 38,
              ),
            ),
          ),
        ],
      ),
      body: PageView(
        controller: _pageController,
        onPageChanged: (index) {
          setState(() => _currentIndex = index);
          _clearVisibleScope(destinations[index]);
        },
        physics: const NeverScrollableScrollPhysics(),
        children: _pageChildren(destinations),
      ),
      bottomNavigationBar: Container(
        decoration: BoxDecoration(border: Border(top: BorderSide(color: palette.border, width: 1))),
        child: NavigationBar(
          backgroundColor: palette.background,
          indicatorColor: palette.secondary,
          surfaceTintColor: Colors.transparent,
          selectedIndex: _currentIndex,
          onDestinationSelected: _onItemTapped,
          height: 65,
          labelBehavior: NavigationDestinationLabelBehavior.alwaysShow,
          destinations: [
            NavigationDestination(icon: _navIcon(Icons.assignment_outlined, _noveltyCount(0, const ['fallas', 'solicitudes']), palette), selectedIcon: Icon(Icons.assignment, color: palette.foreground), label: 'Disponibles'),
            NavigationDestination(icon: _navIcon(Icons.history_outlined, _noveltyCount(1, const ['fallas', 'solicitudes']), palette), selectedIcon: Icon(Icons.history, color: palette.foreground), label: 'Mis tickets'),
            NavigationDestination(icon: _navIcon(Icons.event_note_outlined, _novelties.count(2, 'programadas'), palette), selectedIcon: Icon(Icons.event_note, color: palette.foreground), label: 'Mantenciones'),
            NavigationDestination(icon: Icon(Icons.map_outlined, color: palette.mutedForeground), selectedIcon: Icon(Icons.map, color: palette.foreground), label: 'Mapa'),
          ],
        ),
      ),
    );
  }

  int _noveltyCount(int tab, List<String> keys) => keys.fold(0, (sum, key) => sum + _novelties.count(tab, key));

  Widget _navIcon(IconData icon, int count, AppColorPalette palette) => Badge(
    isLabelVisible: count > 0,
    label: Text(count > 9 ? '9+' : '$count'),
    child: Icon(icon, color: palette.mutedForeground),
  );
}

class _AvatarMenuItem extends StatelessWidget {
  final IconData icon;
  final String label;
  final bool danger;
  final VoidCallback onTap;

  const _AvatarMenuItem({required this.icon, required this.label, required this.onTap, this.danger = false});

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final color = danger ? palette.destructive : palette.foreground;
    return ListTile(leading: Icon(icon, color: color), title: Text(label, style: TextStyle(color: color)), onTap: onTap, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)));
  }
}

class _UserAvatar extends StatelessWidget {
  final String userName;
  final String surname;
  final double size;

  const _UserAvatar({required this.userName, required this.surname, required this.size});

  @override
  Widget build(BuildContext context) {
    final words = [userName.trim(), surname.trim()].where((value) => value.isNotEmpty).toList();
    final initials = words.map((value) => value.substring(0, 1).toUpperCase()).join();
    final scheme = Theme.of(context).colorScheme;
    return CircleAvatar(
      radius: size / 2,
      backgroundColor: scheme.primary,
      foregroundColor: scheme.onPrimary,
      child: Text(initials.isEmpty ? 'U' : initials, style: TextStyle(fontSize: size * 0.34, fontWeight: FontWeight.w700)),
    );
  }
}
