import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/models/ticket_model.dart';
import 'package:mobile_flutter/screens/mantencion_detail_screen.dart';
import 'package:mobile_flutter/theme/app_theme.dart';
import 'package:mobile_flutter/widgets/solicitud_equipos.dart';

Ticket ticket({bool asignada = false, String estado = 'EN_REVISION'}) =>
    Ticket.fromJson({
      'id': 10,
      'titulo': 'Mantención del laboratorio',
      'descripcion': 'Revisar periféricos',
      'estado': estado,
      'tipo': 'MANTENCION',
      'mantencionProgramada': true,
      'periodo': '2027-1',
      'version': 5,
      'asignaciones': [
        if (asignada) {'usuarioId': 'uno', 'nombre': 'Soporte uno'},
        {'usuarioId': 'dos', 'nombre': 'Soporte dos con apellido extenso'},
      ],
      'itemsEquipo': [
        {
          'id': 11,
          'equipoId': 1,
          'version': 3,
          'resultado': 'APLICADO',
          'resultadoPorNombre': 'Soporte uno',
          'estado': 'REPARADO',
        },
      ],
    });
Widget app(Widget child) => MaterialApp(
  theme: AppTheme.lightTheme,
  home: Scaffold(body: SingleChildScrollView(child: child)),
);
void main() {
  test(
    'asignaciones múltiples y versión sobreviven al JSON sin inventar asignado único',
    () {
      final t = ticket(asignada: true);
      expect(t.mantencionProgramada, isTrue);
      expect(t.esSolicitud, isFalse);
      expect(t.asignado, isNull);
      expect(t.participa('uno'), isTrue);
      expect(t.participa('dos'), isTrue);
      expect(t.participa('ajeno'), isFalse);
      expect(t.periodo, '2027-1');
      expect(t.version, 5);
      expect(t.itemsEquipo.single.version, 3);
      expect(t.itemsEquipo.single.resultadoPorNombre, 'Soporte uno');
    },
  );
  testWidgets('otro soporte puede tomar aun cuando ya la tomó alguien más', (
    tester,
  ) async {
    bool? tomar;
    await tester.pumpWidget(
      app(
        MantencionCabecera(
          ticket: ticket(),
          usuarioId: 'uno',
          rol: 'SOPORTE_TECNICO',
          onParticipar: (v) async {
            tomar = v;
          },
        ),
      ),
    );
    expect(find.text('Tomar mantención'), findsOneWidget);
    await tester.tap(find.text('Tomar mantención'));
    expect(tomar, isTrue);
    expect(tester.takeException(), isNull);
  });
  testWidgets('participante deja; cerrado/admin no ofrecen participar', (
    tester,
  ) async {
    bool? tomar;
    await tester.pumpWidget(
      app(
        MantencionCabecera(
          ticket: ticket(asignada: true),
          usuarioId: 'uno',
          rol: 'SOPORTE_TECNICO',
          onParticipar: (v) async {
            tomar = v;
          },
        ),
      ),
    );
    await tester.tap(find.text('Dejar mantención'));
    expect(tomar, isFalse);
    await tester.pumpWidget(
      app(
        MantencionCabecera(
          ticket: ticket(estado: 'CERRADO'),
          usuarioId: 'uno',
          rol: 'SOPORTE_TECNICO',
          onParticipar: (_) async {},
        ),
      ),
    );
    expect(find.text('Tomar mantención'), findsNothing);
    expect(find.text('Dejar mantención'), findsNothing);
    await tester.pumpWidget(
      app(
        MantencionCabecera(
          ticket: ticket(),
          usuarioId: 'admin',
          rol: 'ADMIN',
          onParticipar: (_) async {},
        ),
      ),
    );
    expect(find.text('Tomar mantención'), findsNothing);
    expect(tester.takeException(), isNull);
  });
  testWidgets(
    'mantención reutiliza checklist con Listo y sin acciones para observadores',
    (tester) async {
      final t = ticket();
      await tester.pumpWidget(
        app(
          SolicitudEquipos(
            ticketId: t.id,
            items: t.itemsEquipo,
            esMantencion: true,
            alcanceEspacioCompleto: false,
            ubicacion: 'Laboratorio',
            puedeEjecutar: false,
            onCambiado: () {},
          ),
        ),
      );
      expect(find.text('Equipos de la mantención'), findsOneWidget);
      expect(find.text('Listo'), findsOneWidget);
      expect(find.text('Aplicado'), findsNothing);
      expect(find.text('Omitido'), findsNothing);
      expect(tester.takeException(), isNull);
    },
  );
  testWidgets('Tomar y nombres largos no desbordan en teléfono angosto', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(
      app(
        MantencionCabecera(
          ticket: ticket(),
          usuarioId: 'uno',
          rol: 'SOPORTE_TECNICO',
          onParticipar: (_) async {},
        ),
      ),
    );
    expect(find.text('Tomar mantención'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
  testWidgets('checklist completo se ajusta al ancho móvil con botones Listo', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final item = TicketEquipmentItem(
      id: 1,
      equipoId: 1,
      estado: 'PENDIENTE',
      resultado: 'PENDIENTE',
    );
    await tester.pumpWidget(
      app(
        SolicitudEquipos(
          ticketId: '1',
          items: [item],
          esMantencion: true,
          alcanceEspacioCompleto: true,
          ubicacion: 'Laboratorio',
          puedeEjecutar: true,
          onCambiado: () {},
        ),
      ),
    );
    expect(find.text('Listo'), findsOneWidget);
    expect(find.text('Laboratorio completo'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
