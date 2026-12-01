/**
 * vw_rl_create_purchase_order.js
 *
 * NetSuite RESTlet that creates a Purchase Order (LPO) from a JSON payload
 * sent by the Truefoods/Sanifu Laravel integrator.
 *
 * Script ID:  customscript_vw_rl_create_purchase_order
 * Deploy ID:  customdeploy_vw_rl_create_purchase_order
 *
 * Method: POST
 * Endpoint (Laravel): POST /api/truefoods-sanifu/create/purchase-order
 *
 * A purchase order needs at least one line, either an item line (raw materials /
 * stock purchases) or an expense line (services charged to a GL account).
 *
 * Expected request body (JSON):
 * {
 *   "vendorId":       2045,                  // (mandatory) Vendor internal ID
 *   "tranDate":       "2026-11-02",          // (mandatory) YYYY-MM-DD
 *   "externalId":     "LPO-000123",          // Sanifu LPO number; NetSuite rejects a repeat
 *   "tranId":         "LPO-000123",          // Document number (only if auto-numbering is off)
 *   "dueDate":        "2026-11-16",          // Expected receipt date, YYYY-MM-DD
 *   "memo":           "Monthly flour order",
 *   "subsidiary":     1,
 *   "location":       5,                     // Receiving location
 *   "department":     2,                     // Division
 *   "classId":        1,                     // Cost center
 *   "currency":       1,
 *   "terms":          3,
 *   "employee":       1307,                  // Requestor / buyer
 *   "approvalStatus": 1,                     // 1 = Pending Approval, 2 = Approved
 *   "items": [
 *     {
 *       "itemId":      812,                  // (mandatory) Item internal ID
 *       "quantity":    20,                   // (mandatory)
 *       "rate":        3500,
 *       "amount":      70000,
 *       "units":       4,                    // Unit of measure internal ID
 *       "description": "Wheat flour 50kg",
 *       "taxCode":     7,
 *       "location":    5,
 *       "department":  2,
 *       "classId":     1,
 *       "expectedReceiptDate": "2026-11-10"
 *     }
 *   ],
 *   "expenses": [
 *     {
 *       "accountId":   612,                  // (mandatory) Expense account internal ID
 *       "amount":      15000,                // (mandatory)
 *       "memo":        "Transport",
 *       "taxCode":     7,
 *       "location":    5,
 *       "department":  2,
 *       "classId":     1
 *     }
 *   ]
 * }
 *
 * Success response:
 * {
 *   "success":         true,
 *   "purchaseOrderId": 3890011,
 *   "tranId":          "PO123",
 *   "message":         "Purchase order created successfully"
 * }
 *
 * Error response:
 * {
 *   "success": false,
 *   "error": {
 *     "type":    "ERROR_CODE",
 *     "message": "Human-readable error message",
 *     "details": <optional native error object>
 *   }
 * }
 *
 * @NApiVersion 2.1
 * @NScriptType Restlet
 * @NModuleScope Public
 */
define(['N/record', 'N/log', 'N/error'], function (record, log, error) {

    /**
     * Required top-level fields.
     */
    var REQUIRED_FIELDS = ['vendorId', 'tranDate'];

    /**
     * Required per-line fields.
     */
    var REQUIRED_ITEM_FIELDS = ['itemId', 'quantity'];
    var REQUIRED_EXPENSE_FIELDS = ['accountId', 'amount'];

    /**
     * Entry point for POST requests.
     *
     * @param {Object} requestBody - Parsed JSON payload
     * @returns {Object}
     */
    function doPost(requestBody) {
        try {
            log.debug({ title: 'create_purchase_order: request', details: JSON.stringify(requestBody) });

            // ----- Validate payload --------------------------------------------------
            for (var i = 0; i < REQUIRED_FIELDS.length; i++) {
                var key = REQUIRED_FIELDS[i];
                if (isBlank(requestBody[key])) {
                    return buildError('MISSING_REQUIRED_PARAMETER', key + ' is required');
                }
            }

            var items = requestBody.items || [];
            var expenses = requestBody.expenses || [];

            if (!Array.isArray(items) || !Array.isArray(expenses)) {
                return buildError('INVALID_LINES', 'items and expenses must be arrays');
            }
            if (items.length === 0 && expenses.length === 0) {
                return buildError('INVALID_LINES', 'at least one line is required in items or expenses');
            }

            var lineError = validateLines('items', items, REQUIRED_ITEM_FIELDS) ||
                validateLines('expenses', expenses, REQUIRED_EXPENSE_FIELDS);
            if (lineError) {
                return buildError('MISSING_REQUIRED_LINE_PARAMETER', lineError);
            }

            // ----- Build the Purchase Order record ----------------------------------
            var po = record.create({
                type: record.Type.PURCHASE_ORDER,
                isDynamic: true
            });

            // -- Header --
            // Subsidiary goes in right after the vendor so that location, currency
            // and the account lists are sourced for the correct subsidiary.
            po.setValue({ fieldId: 'entity', value: requestBody.vendorId });
            setIfPresent(po, 'subsidiary',      requestBody.subsidiary);

            setIfPresent(po, 'externalid',      requestBody.externalId);
            setIfPresent(po, 'tranid',          requestBody.tranId);
            setIfPresent(po, 'memo',            requestBody.memo);
            setIfPresent(po, 'currency',        requestBody.currency);
            setIfPresent(po, 'terms',           requestBody.terms);
            setIfPresent(po, 'employee',        requestBody.employee);
            setIfPresent(po, 'location',        requestBody.location);
            setIfPresent(po, 'class',      requestBody.department);
            setIfPresent(po, 'department',           requestBody.classId);
            setIfPresent(po, 'approvalstatus',  requestBody.approvalStatus);

            // Dates
            setDateIfPresent(po, 'trandate',    requestBody.tranDate);
            setDateIfPresent(po, 'duedate',     requestBody.dueDate);

            // -- Item lines --
            items.forEach(function (line, idx) {
                withLineContext('items', idx, function () {
                    po.selectNewLine({ sublistId: 'item' });

                    po.setCurrentSublistValue({ sublistId: 'item', fieldId: 'item',     value: line.itemId });
                    // Units before quantity/rate so the rate is read in the chosen unit
                    setSublistIfPresent(po, 'item', 'units',       line.units);
                    po.setCurrentSublistValue({ sublistId: 'item', fieldId: 'quantity', value: line.quantity });

                    setSublistIfPresent(po, 'item', 'rate',        line.rate);
                    setSublistIfPresent(po, 'item', 'amount',      line.amount);
                    setSublistIfPresent(po, 'item', 'description', line.description);
                    setSublistIfPresent(po, 'item', 'taxcode',     line.taxCode);
                    setSublistIfPresent(po, 'item', 'location',    line.location);
                    setSublistIfPresent(po, 'item', 'department',  line.department);
                    setSublistIfPresent(po, 'item', 'class',       line.classId);

                    if (!isBlank(line.expectedReceiptDate)) {
                        po.setCurrentSublistValue({
                            sublistId: 'item',
                            fieldId:   'expectedreceiptdate',
                            value:     parseLocalDate(line.expectedReceiptDate)
                        });
                    }

                    po.commitLine({ sublistId: 'item' });
                });
            });

            // -- Expense lines --
            expenses.forEach(function (line, idx) {
                withLineContext('expenses', idx, function () {
                    po.selectNewLine({ sublistId: 'expense' });

                    po.setCurrentSublistValue({ sublistId: 'expense', fieldId: 'account', value: line.accountId });
                    po.setCurrentSublistValue({ sublistId: 'expense', fieldId: 'amount',  value: line.amount });

                    setSublistIfPresent(po, 'expense', 'memo',       line.memo);
                    setSublistIfPresent(po, 'expense', 'taxcode',    line.taxCode);
                    setSublistIfPresent(po, 'expense', 'location',   line.location);
                    setSublistIfPresent(po, 'expense', 'department', line.department);
                    setSublistIfPresent(po, 'expense', 'class',      line.classId);

                    po.commitLine({ sublistId: 'expense' });
                });
            });

            // ----- Save -------------------------------------------------------------
            var purchaseOrderId = po.save({
                enableSourcing:        true,
                ignoreMandatoryFields: false
            });

            // Re-load lightly to return the tranId
            var saved = record.load({ type: record.Type.PURCHASE_ORDER, id: purchaseOrderId, isDynamic: false });
            var tranId = saved.getValue({ fieldId: 'tranid' });

            log.audit({ title: 'create_purchase_order: success', details: 'id=' + purchaseOrderId + ' tranId=' + tranId });

            return {
                success:         true,
                purchaseOrderId: purchaseOrderId,
                tranId:          tranId,
                message:         'Purchase order created successfully'
            };

        } catch (ex) {
            log.error({
                title:   'create_purchase_order: exception',
                details: (ex && ex.toString ? ex.toString() : ex) + ' | stack: ' + (ex && ex.stack)
            });

            return {
                success: false,
                error: {
                    type:    (ex && ex.name)    ? ex.name    : 'UNEXPECTED_ERROR',
                    message: (ex && ex.message) ? ex.message : 'An unexpected error occurred',
                    details: (ex && ex.toString) ? ex.toString() : null
                }
            };
        }
    }

    // ------------------------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------------------------

    function isBlank(value) {
        return value === undefined || value === null || value === '';
    }

    /**
     * Returns a message for the first line missing a required field, or null.
     */
    function validateLines(listName, lines, requiredFields) {
        for (var li = 0; li < lines.length; li++) {
            var line = lines[li] || {};
            for (var lf = 0; lf < requiredFields.length; lf++) {
                if (isBlank(line[requiredFields[lf]])) {
                    return listName + '[' + li + '].' + requiredFields[lf] + ' is required';
                }
            }
        }
        return null;
    }

    /**
     * Runs a line builder and re-throws any failure with the line it came from,
     * so the caller can tell which line NetSuite rejected.
     */
    function withLineContext(listName, idx, fn) {
        try {
            fn();
        } catch (e) {
            throw error.create({
                name:    (e && e.name) ? e.name : 'INVALID_LINE',
                message: listName + '[' + idx + ']: ' + ((e && e.message) ? e.message : e)
            });
        }
    }

    function setIfPresent(rec, fieldId, value) {
        if (isBlank(value)) return;
        rec.setValue({ fieldId: fieldId, value: value });
    }

    function setDateIfPresent(rec, fieldId, value) {
        if (isBlank(value)) return;

        var d = parseLocalDate(value);
        if (d && !isNaN(d.getTime())) {
            rec.setValue({ fieldId: fieldId, value: d });
        }
    }

    /**
     * Parse a date string into a Date at LOCAL (server) midnight.
     *
     * IMPORTANT: do not use `new Date('YYYY-MM-DD')` here. JavaScript parses a
     * date-only ISO string as UTC midnight; when NetSuite renders it in the
     * account/server timezone (any negative UTC offset) the date shifts back one
     * day (e.g. 2026-06-18 saved as the 17th). Building the Date from explicit
     * y/m/d numbers anchors it to local midnight, avoiding the shift.
     *
     * Supports "YYYY-MM-DD" and "DD/MM/YYYY".
     *
     * @param {string} value
     * @returns {Date|null}
     */
    function parseLocalDate(value) {
        var s = String(value).trim();
        var y, m, day, parts;

        // YYYY-MM-DD (optionally with a trailing time component)
        if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
            parts = s.substring(0, 10).split('-');
            y = parseInt(parts[0], 10);
            m = parseInt(parts[1], 10) - 1;
            day = parseInt(parts[2], 10);
            return new Date(y, m, day);
        }

        // DD/MM/YYYY
        if (s.indexOf('/') !== -1) {
            parts = s.split('/');
            if (parts.length === 3) {
                day = parseInt(parts[0], 10);
                m = parseInt(parts[1], 10) - 1;
                y = parseInt(parts[2], 10);
                return new Date(y, m, day);
            }
        }

        // Fallback: let the engine try (e.g. full ISO datetimes)
        var d = new Date(s);
        return isNaN(d.getTime()) ? null : d;
    }

    function setSublistIfPresent(rec, sublistId, fieldId, value) {
        if (isBlank(value)) return;
        rec.setCurrentSublistValue({ sublistId: sublistId, fieldId: fieldId, value: value });
    }

    function buildError(type, message) {
        return {
            success: false,
            error: { type: type, message: message }
        };
    }

    return {
        post: doPost
    };
});
