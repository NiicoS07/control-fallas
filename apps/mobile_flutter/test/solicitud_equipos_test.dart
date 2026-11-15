import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/models/ticket_model.dart';
import 'package:mobile_flutter/theme/app_theme.dart';
import 'package:mobile_flutter/tickets/solicitud_ejecucion.dart' as reglas;
import 'package:mobile_flutter/widgets/solicitud_equipos.dart';

/// La lista de equipos de una SOLICITUD: el aviso que explica por qué no hay
/// botones, el "Tomar ticket" y el enlace con el plano.
TicketEquipmentItem _item(int id, {String? resultado, String? codigo}) =>
    TicketEquipmentItem.fromJson({
      'id': id,
      'equipoId': id * 10,
      'estado': 'PENDIENTE',
      'resultado': resultado ?? 'PENDIENTE',
      'equipo': {
        'id': id * 10,
        'codigoQR': codigo ?? 'EQP-$id',
        'estado': 'ACTIVO',
        'tipo': 'Computador',
      },
    });

Widget _app(Widget hijo) => MaterialApp(
  theme: AppTheme.lightTheme,
  home: Scaffold(body: SingleChildScrollView(child: hijo)),
);

Widget _lista({
  reglas.MotivoSolicitud motivo = reglas.MotivoSolicitud.ninguno,
  String? asignadoANombre,
  String estado = 'PENDIENTE',
  String? userRol = 'SOPORTE_TECNICO',
  VoidCallback? onTomar,
  bool puedeEjecutar = false,
  int? seleccionado,
  void Function(int equipoId)? onSeleccionar,
  String? Function(int equipoId)? posicionDe,
  List<TicketEquipmentItem>? items,
}) => _app(
  SolicitudEquipos(
    ticketId: '1',
    items: items ?? [_item(1), _item(2)],
    alcanceEspacioCompleto: false,
    ubicacion: 'Laboratorio',
    puedeEjecutar: puedeEjecutar,
    motivo: motivo,
    asignadoANombre: asignadoANombre,
    estado: estado,
    userRol: userRol,
    onTomar: onTomar == null
        ? null
        : () async {
            onTomar();
          },
    seleccionado: seleccionado,
    onSeleccionar: onSeleccionar,
    posicionDe: posicionDe,
    onCambiado: () {},
  ),
);

void main() {
  group('aviso de por qué no hay botones', () {
    testWidgets('sin asignar: invita a tomar el ticket y ofrece el botón', (
      tester,
    ) async {
      var tomado = false;
      await tester.pumpWidget(
        _lista(
          motivo: reglas.MotivoSolicitud.sinAsignar,
          onTomar: () => tomado = true,
        ),
      );

      expect(find.text('Toma este ticket para ejecutarla.'), findsOneWidget);
      await tester.tap(find.text('Tomar ticket'));
      expect(tomado, isTrue);
    });

    testWidgets('asignada a otro: dice quién la ejecuta y no ofrece tomarla', (
      tester,
    ) async {
      await tester.pumpWidget(
        _lista(
          motivo: reglas.MotivoSolicitud.asignadaAOtro,
          asignadoANombre: 'Ana',
          onTomar: () {},
        ),
      );

      expect(find.textContaining('la ejecuta Ana'), findsOneWidget);
      expect(find.text('Tomar ticket'), findsNothing);
    });

    testWidgets('un rol que no ejecuta tampoco ve el botón de tomar', (
      tester,
    ) async {
      await tester.pumpWidget(
        _lista(
          motivo: reglas.MotivoSolicitud.sinAsignar,
          userRol: 'ADMIN',
          onTomar: () {},
        ),
      );

      expect(find.text('Toma este ticket para ejecutarla.'), findsOneWidget);
      expect(find.text('Tomar ticket'), findsNothing);
    });

    testWidgets('cerrada: lo dice y no ofrece nada', (tester) async {
      await tester.pumpWidget(
        _lista(
          motivo: reglas.MotivoSolicitud.terminada,
          estado: 'CERRADO',
          onTomar: () {},
        ),
      );

      expect(find.textContaining('ya está cerrada'), findsOneWidget);
      expect(find.text('Tomar ticket'), findsNothing);
    });

    testWidgets('quien sí puede ejecutar no ve ningún aviso', (tester) async {
      await tester.pumpWidget(_lista(puedeEjecutar: true));

      expect(find.textContaining('Toma este ticket'), findsNothing);
      expect(find.textContaining('Solo el soporte asignado'), findsNothing);
      // En su lugar, las acciones por equipo.
      expect(find.text('Aplicado'), findsNWidgets(2));
    });
  });

  group('equipos', () {
    testWidgets('muestra el puesto de cada equipo cuando el plano lo sabe', (
      tester,
    ) async {
      await tester.pumpWidget(
        _lista(
          posicionDe: (equipoId) => equipoId == 10 ? 'Fila 1, puesto 1' : null,
        ),
      );

      expect(find.text('Fila 1, puesto 1'), findsOneWidget);
    });

    testWidgets('tocar una ficha avisa qué equipo es', (tester) async {
      final tocados = <int>[];
      await tester.pumpWidget(_lista(onSeleccionar: tocados.add));

      await tester.tap(find.text('EQP-2'));
      await tester.pump();

      expect(tocados, [20]);
    });

    testWidgets('respeta el orden en que le entregan los equipos', (
      tester,
    ) async {
      await tester.pumpWidget(
        _lista(
          items: [
            _item(2, codigo: 'EQP-SEGUNDO'),
            _item(1, codigo: 'EQP-PRIMERO'),
          ],
        ),
      );

      final primero = tester.getTopLeft(find.text('EQP-SEGUNDO')).dy;
      final segundo = tester.getTopLeft(find.text('EQP-PRIMERO')).dy;
      expect(primero, lessThan(segundo));
    });

    testWidgets('selección usa borde azul tenue y chip de estado suave', (
      tester,
    ) async {
      await tester.pumpWidget(_lista(seleccionado: 10));

      final row = find
          .ancestor(of: find.text('EQP-1'), matching: find.byType(ClipRRect))
          .first;
      final rowContainer = tester.widget<Container>(
        find.descendant(of: row, matching: find.byType(Container)).first,
      );
      final border =
          (rowContainer.decoration! as BoxDecoration).border! as Border;
      expect(border.top.color.toARGB32(), 0x997AA7E8);
      expect(border.top.width, 1.5);

      final chip = tester.widget<Container>(
        find
            .ancestor(
              of: find.text('Pendiente').first,
              matching: find.byType(Container),
            )
            .first,
      );
      final chipDecoration = chip.decoration! as BoxDecoration;
      expect(chipDecoration.borderRadius, BorderRadius.circular(20));
      expect(chipDecoration.color?.a, lessThan(.2));
    });
  });
}
