from flask import render_template, request, redirect, url_for, flash, session
from database.models.client import Client
from database.models.attendance import Attendance
from database.models.inventory import Product
from database.models.payment import Payment, SHIFT_MORNING, SHIFT_AFTERNOON
from database.models.cash_register import CashRegister
from database.models.expense import Expense
from database.models.sales import Sale
from database.db import db
from services.membership_service import MembershipService
from services.payment_service import PaymentService
from services.avatar_service import AvatarService
import pytz
from datetime import datetime, timedelta, date as date_type

BOGOTA = pytz.timezone('America/Bogota')


class DashboardController:
    @staticmethod
    def index():
        now   = datetime.now(BOGOTA)
        today = now.date()

        # Rol: el admin ve todo; la recepcionista ve SOLO lo que ella vendió hoy.
        is_admin = session.get('user_role') == 'admin'
        uid      = session.get('user_id')

        # Inicio del mes actual (reemplaza el antiguo JUNE_START hardcodeado).
        # Se recalcula cada vez, así las cifras "desde inicio de mes" se
        # reinician automáticamente cada mes sin tocar el código.
        JUNE_START = date_type(today.year, today.month, 1)

        # ── Abrir caja (POST) ─────────────────────────────────────────
        if request.method == 'POST':
            try:
                opening = float(request.form.get('opening_cash', 0))
                cr = CashRegister.query.filter_by(date=today).first()
                if cr:
                    cr.opening_cash = opening
                    cr.notes = request.form.get('cash_notes', '')
                else:
                    cr = CashRegister(date=today, opening_cash=opening,
                                      notes=request.form.get('cash_notes', ''))
                    db.session.add(cr)
                db.session.commit()
                flash(f'✅ Caja abierta con ${opening:,.0f}', 'success')
            except Exception as e:
                db.session.rollback()
                flash(f'Error al abrir caja: {e}', 'danger')
            return redirect(url_for('dashboard.index'))

        # Inicio del día con timezone explícita
        start_of_day = BOGOTA.localize(datetime(today.year, today.month, today.day, 0, 0, 0))

        # ── Caja base del día ─────────────────────────────────────────
        cash_register = CashRegister.query.filter_by(date=today).first()
        opening_cash  = cash_register.opening_cash if cash_register else None

        # ── Estadísticas generales ────────────────────────────────────
        stats = {
            'total_clients':      Client.query.filter_by(is_active=True).count(),
            'active_memberships': MembershipService.count_active(),
            'expiring_soon':      MembershipService.count_expiring_soon(),
            'expired':            MembershipService.count_expired(),
            'today_income':       PaymentService.today_income(),
            'month_income':       PaymentService.month_income(),
            'june_income':        PaymentService.income_since(JUNE_START),
            'today_attendance':   Attendance.query.filter(
                                      Attendance.check_in >= start_of_day
                                  ).count(),
            'low_stock':          Product.query.filter(
                                      Product.quantity <= Product.min_stock,
                                      Product.is_active == True,
                                  ).count(),
        }

        # ── Ingresos de inventario (ventas de productos) ──────────────
        # Hoy
        today_sales_q = Sale.query.filter(
            db.func.date(Sale.sale_date) == today,
            Sale.is_deleted == False,
        )
        if not is_admin:
            today_sales_q = today_sales_q.filter(Sale.created_by == uid)
        today_sales = today_sales_q.all()
        today_inventory_income = sum(s.total for s in today_sales)

        # Mes actual
        from sqlalchemy import extract
        month_sales = Sale.query.filter(
            extract('month', Sale.sale_date) == now.month,
            extract('year',  Sale.sale_date) == now.year,
            Sale.is_deleted == False,
        ).all()
        month_inventory_income = sum(s.total for s in month_sales)

        # Desde junio
        june_sales = Sale.query.filter(
            Sale.sale_date >= BOGOTA.localize(datetime(JUNE_START.year, JUNE_START.month, JUNE_START.day)),
            Sale.is_deleted == False,
        ).all()
        june_inventory_income = sum(s.total for s in june_sales)

        # ── Egresos ───────────────────────────────────────────────────
        # Hoy
        today_expenses_list = (
            Expense.query.filter_by(date=today).order_by(Expense.created_at.desc()).all()
            if is_admin else []
        )
        today_expenses_total = sum(e.amount for e in today_expenses_list)

        # Mes actual
        month_expenses = Expense.query.filter(
            extract('month', Expense.date) == now.month,
            extract('year',  Expense.date) == now.year,
        ).all()
        month_expenses_total = sum(e.amount for e in month_expenses)

        # Desde junio
        june_expenses = Expense.query.filter(Expense.date >= JUNE_START).all()
        june_expenses_total = sum(e.amount for e in june_expenses)

        # ── Desglose por método de pago ───────────────────────────────
        june_payments = PaymentService.payments_since_raw(JUNE_START)
        june_breakdown = {}
        for p in june_payments:
            from utils.helpers import parse_payment_split
            for method, monto in parse_payment_split(p.payment_method):
                val = monto if monto is not None else p.amount
                june_breakdown[method] = june_breakdown.get(method, 0) + val

        # ── Alertas: próximas a vencer (≤3 días) — excluye plan Diario ──
        from database.models.membership import Membership as MembershipModel
        warn_limit = today + timedelta(days=3)
        expiring_payments = (
            Payment.query
            .join(MembershipModel, Payment.membership_id == MembershipModel.id)
            .filter(
                Payment.end_date >= today,
                Payment.end_date <= warn_limit,
                Payment.is_deleted == False,
                Payment.is_frozen == False,
                MembershipModel.membership_type != 'diario',
            )
            .order_by(Payment.end_date.asc())
            .all()
        )

        # ── Alertas: ya vencidas — excluye plan Diario y clientes con membresía activa ──
        # Primero obtenemos los client_ids que tienen al menos 1 pago activo hoy
        active_client_ids = db.session.query(Payment.client_id).filter(
            db.or_(Payment.end_date >= today, Payment.is_frozen == True),
            Payment.is_deleted == False,
        ).distinct().subquery()

        expired_payments = (
            Payment.query
            .join(MembershipModel, Payment.membership_id == MembershipModel.id)
            .filter(
                Payment.end_date < today,
                Payment.is_deleted == False,
                Payment.is_frozen == False,
                MembershipModel.membership_type != 'diario',
                # Excluir clientes que ya tienen otra membresía activa
                Payment.client_id.notin_(active_client_ids),
            )
            .order_by(Payment.end_date.desc())
            .limit(10)
            .all()
        )

        # ── Caja del día: desglose por método ─────────────────────────
        today_payments_q = Payment.query.filter(
            Payment.payment_date == today,
            Payment.is_deleted   == False,
        )
        if not is_admin:
            today_payments_q = today_payments_q.filter(Payment.created_by == uid)
        today_payments = today_payments_q.all()

        # Pagos reales (excluye espejo del plan pareja que tiene amount=0)
        today_payments_real = [p for p in today_payments if p.amount > 0]

        # Ingreso de hoy: admin = todo el gimnasio; recepcionista = solo lo suyo
        stats['today_income'] = sum(p.amount for p in today_payments_real)

        cash_breakdown = {}
        for p in today_payments_real:
            from utils.helpers import parse_payment_split
            for method, monto in parse_payment_split(p.payment_method):
                # Si viene con monto del split, usarlo; si no, usar p.amount completo
                val = monto if monto is not None else p.amount
                cash_breakdown[method] = cash_breakdown.get(method, 0) + val

        month_payments = PaymentService.month_payments_raw()
        month_payments_real = [p for p in month_payments if p.amount > 0]
        month_breakdown = {}
        for p in month_payments_real:
            from utils.helpers import parse_payment_split
            for method, monto in parse_payment_split(p.payment_method):
                val = monto if monto is not None else p.amount
                month_breakdown[method] = month_breakdown.get(method, 0) + val

        # ── Desglose por turno (hoy) ──────────────────────────────────
        morning_income   = sum(p.amount for p in today_payments_real if p.shift == SHIFT_MORNING)
        afternoon_income = sum(p.amount for p in today_payments_real if p.shift == SHIFT_AFTERNOON)

        # ── Desglose por método × turno ───────────────────────────────
        shift_breakdown = {}
        for p in today_payments_real:
            from utils.helpers import parse_payment_split
            turno = p.shift or SHIFT_MORNING
            for method, monto in parse_payment_split(p.payment_method):
                val = monto if monto is not None else p.amount
                if method not in shift_breakdown:
                    shift_breakdown[method] = {SHIFT_MORNING: 0, SHIFT_AFTERNOON: 0}
                shift_breakdown[method][turno] = shift_breakdown[method].get(turno, 0) + val

        # ── Membresías vendidas hoy: cuántas y de qué tipo, por turno ──
        # (turno mañana = "Día", turno tarde = "Noche")
        # today_payments_real ya excluye el pago espejo del Plan Pareja
        # (amount=0), así que cada Plan Pareja vendido cuenta una sola vez.
        membership_sales_today = {}
        for p in today_payments_real:
            turno = p.shift or SHIFT_MORNING
            plan_name = p.membership.name if p.membership else 'Sin plan'
            if plan_name not in membership_sales_today:
                membership_sales_today[plan_name] = {SHIFT_MORNING: 0, SHIFT_AFTERNOON: 0}
            membership_sales_today[plan_name][turno] = membership_sales_today[plan_name].get(turno, 0) + 1

        total_memberships_sold_today = len(today_payments_real)
        total_sales_morning   = sum(v.get(SHIFT_MORNING, 0)   for v in membership_sales_today.values())
        total_sales_afternoon = sum(v.get(SHIFT_AFTERNOON, 0) for v in membership_sales_today.values())

        # Ganancia neta del día = ingresos membresías + inventario - base - egresos
        net_income = (stats['today_income'] + today_inventory_income
                      - (opening_cash or 0) - today_expenses_total)
        if not is_admin:
            net_income = None   # la ganancia neta del gimnasio es solo del admin

        # ── Ganancias exclusivas plan Diario ─────────────────────────
        # Se filtra por payment_date (fecha en que se registró el pago),
        # no por start_date. Así un pago viejo registrado hoy NO suma al día,
        # y un pago del mes pasado NO suma al mes actual.
        from database.models.membership import Membership as MembershipModel
        from sqlalchemy import extract as sql_extract

        daily_today_payments = (
            Payment.query
            .join(MembershipModel, Payment.membership_id == MembershipModel.id)
            .filter(
                Payment.payment_date == today,
                Payment.is_deleted   == False,
                MembershipModel.membership_type == 'diario',
                *([] if is_admin else [Payment.created_by == uid]),
            ).all()
        )
        daily_today_income = sum(p.amount for p in daily_today_payments)
        daily_count_today  = len(daily_today_payments)

        daily_month_payments = (
            Payment.query
            .join(MembershipModel, Payment.membership_id == MembershipModel.id)
            .filter(
                sql_extract('month', Payment.payment_date) == now.month,
                sql_extract('year',  Payment.payment_date) == now.year,
                Payment.is_deleted == False,
                MembershipModel.membership_type == 'diario',
            ).all()
        )
        daily_month_income = sum(p.amount for p in daily_month_payments)
        daily_count_month  = len(daily_month_payments)

        # ── Últimos 10 pagos recientes (solo admin) ─────────────────────
        # Orden por fecha/hora de registro real; excluye espejos de plan
        # pareja/familiar (amount = 0) y pagos eliminados.
        recent_payments = []
        if is_admin:
            recent_payments = (
                Payment.query
                .filter(Payment.is_deleted == False, Payment.amount > 0)
                .order_by(Payment.created_at.desc(), Payment.id.desc())
                .limit(10)
                .all()
            )

        # ── Personaje 3D (solo admin / recepcionista) ─────────────────
        role = session.get('user_role')
        avatar_enabled = role in AvatarService.ALLOWED_ROLES
        avatar_cfg, avatar_saved = (AvatarService.get_state(uid, role)
                                    if avatar_enabled else (None, False))   # 1 sola consulta
        avatar_assets  = AvatarService.client_assets() if avatar_enabled else None
        avatar_greet   = session.pop('avatar_greet', False)   # solo la 1.ª vez tras iniciar sesión

        return render_template(
            'dashboard/dashboard.html',
            avatar_enabled          = avatar_enabled,
            avatar_cfg              = avatar_cfg,
            avatar_saved            = avatar_saved,
            avatar_greet            = avatar_greet,
            avatar_assets           = avatar_assets,
            is_admin                = is_admin,
            recent_payments         = recent_payments,
            stats                   = stats,
            today                   = today,
            expiring_payments       = expiring_payments,
            expired_payments        = expired_payments,
            cash_breakdown          = cash_breakdown,
            month_breakdown         = month_breakdown,
            june_breakdown          = june_breakdown,
            opening_cash            = opening_cash,
            morning_income          = morning_income,
            afternoon_income        = afternoon_income,
            shift_breakdown         = shift_breakdown,
            net_income              = net_income,
            # Egresos
            today_expenses_list     = today_expenses_list,
            today_expenses_total    = today_expenses_total,
            month_expenses_total    = month_expenses_total,
            june_expenses_total     = june_expenses_total,
            # Inventario separado
            today_inventory_income  = today_inventory_income,
            month_inventory_income  = month_inventory_income,
            june_inventory_income   = june_inventory_income,
            # Diarios
            daily_today_income      = daily_today_income,
            daily_today_count       = daily_count_today,
            daily_month_income      = daily_month_income,
            daily_month_count       = daily_count_month,
            # Membresías vendidas hoy (por tipo y turno día/noche)
            membership_sales_today        = membership_sales_today,
            total_memberships_sold_today  = total_memberships_sold_today,
            total_sales_morning           = total_sales_morning,
            total_sales_afternoon         = total_sales_afternoon,
        )
