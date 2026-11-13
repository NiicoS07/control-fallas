import 'package:flutter/foundation.dart';

class TicketNoveltyStore extends ChangeNotifier {
  final Set<String> _seenIds = {};
  final Map<int, Map<String, Set<String>>> _pending = {};

  int count(int tab, String segment) => _pending[tab]?[segment]?.length ?? 0;

  bool contains(int tab, String segment, String id) =>
      _pending[tab]?[segment]?.contains(id) == true;

  void add({required String id, required int tab, required String segment}) {
    if (!_seenIds.add(id)) return;
    (_pending[tab] ??= {})[segment] ??= <String>{};
    _pending[tab]![segment]!.add(id);
    notifyListeners();
  }

  void clear(int tab, [String? segment]) {
    if (segment == null) {
      _pending.remove(tab);
    } else {
      _pending[tab]?.remove(segment);
      if (_pending[tab]?.isEmpty == true) _pending.remove(tab);
    }
    notifyListeners();
  }
}
