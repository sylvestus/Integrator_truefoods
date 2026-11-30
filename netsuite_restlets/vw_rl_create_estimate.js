/**
 * vw_rl_create_estimate.js
 *
 * NetSuite RESTlet that creates an Estimate (record type "estimate" / quote)
 * from a JSON payload sent by the Truefoods/Sanifu Laravel integrator.
 *
 * Script ID:  customscript_vw_rl_create_estimate
 * Deploy ID:  customdeploy_vw_rl_create_estimate
 *
 * Method: POST
 * Endpoint (Laravel): POST /api/truefoods-sanifu/create/estimate
 *
 * Expected request body (JSON):
 * {
 *   "customerId":        1378,                  // (mandatory) Customer internal ID
 *   "entityStatus":      8,                     // Estimate status internal ID
 *   "memo":              "Quote for Q2",
 *   "tranDate":          "2026-05-21",          // YYYY-MM-DD
 *   "expectedCloseDate": "2026-06-15",          // YYYY-MM-DD
 *   "dueDate":           "2026-06-30",
 *   "shipDate":          "2026-06-20",
 *   "otherRefNum":       "PO-EST-12345",
 *   "terms":             3,
 *   "salesRep":          1307,
 *   "department":        2,
 *   "classId":           1,
 *   "location":          5,
 *   "subsidiary":        1,
 *   "currency":          1,
 *   "shipTo":            1234,                  // Customer address-book line ID
 *   "salesType":         1,                     // Custom field (TruFoods)
 *   "channel":           2,                     // Custom field (TruFoods)
 *   "region":            3,                     // Custom field (TruFoods)
 *   "widgetLink":        "https://...",         // Custom field (TruFoods)
 *   "probability":       75,
 *   "items": [
 *     {
 *       "itemId":      355,
 *       "quantity":    2,
 *       "rate":        500,
 *       "amount":      1000,
 *       "description": "Burger",
 *       "location":    5
 *       // NOTE: taxCode is ignored. Tax is sourced from the item's tax schedule.
 *     }
 *   ]
 * }
 *
 * Success response:
 * {
 *   "success":    true,
 *   "estimateId": 3890011,
 *   "tranId":     "EST123",
 *   "message":    "Estimate created successfully"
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
define(['N/record', 'N/log', 'N/error', 'N/search'], function (record, log, error, search) {

    /**
     * Get the terms assigned on the customer record.
     * @param {string|number} customerId
     * @returns {string|null} Terms internal ID, or null if the customer has none
     */
    function getCustomerTerms(customerId) {
        var result = search.lookupFields({
            type:    search.Type.CUSTOMER,
            id:      customerId,
            columns: ['terms']
        });
        return (result.terms && result.terms.length > 0) ? result.terms[0].value : null;
    }

    /**
     * Custom field mappings (TruFoods specific).
     * Adjust the right-hand side to the actual custbody_* ids in your account.
     */
    var CUSTOM_FIELDS = {
        salesType:  'custbody_tf_sales_type',
        channel:    'custbody_tf_channel',
        region:     'custbody_tf_region',
        widgetLink: 'custbody_tf_widget_link'
    };

    /**
     * Required top-level fields.
     */
    var REQUIRED_FIELDS = ['customerId', 'items'];

    /**
     * Required per-line fields.
     */
    var REQUIRED_LINE_FIELDS = ['itemId', 'quantity'];

    /**
     * Entry point for POST requests.
     *
     * @param {Object} requestBody - Parsed JSON payload
     * @returns {Object}
     */
    function doPost(requestBody) {
        try {
            log.debug({ title: 'create_estimate: request', details: JSON.stringify(requestBody) });

            // ----- Validate payload --------------------------------------------------
            for (var i = 0; i < REQUIRED_FIELDS.length; i++) {
                var key = REQUIRED_FIELDS[i];
                if (requestBody[key] === undefined || requestBody[key] === null || requestBody[key] === '') {
                    return buildError('MISSING_REQUIRED_PARAMETER', key + ' is required');
                }
            }

            if (!Array.isArray(requestBody.items) || requestBody.items.length === 0) {
                return buildError('INVALID_ITEMS', 'items must be a non-empty array');
            }

            for (var li = 0; li < requestBody.items.length; li++) {
                var line = requestBody.items[li];
                for (var lf = 0; lf < REQUIRED_LINE_FIELDS.length; lf++) {
                    var lkey = REQUIRED_LINE_FIELDS[lf];
                    if (line[lkey] === undefined || line[lkey] === null || line[lkey] === '') {
                        return buildError(
                            'MISSING_REQUIRED_LINE_PARAMETER',
                            'items[' + li + '].' + lkey + ' is required'
                        );
                    }
                }
            }

            // ----- Build the Estimate record ----------------------------------------
            var estimate = record.create({
                type: record.Type.ESTIMATE,
                isDynamic: true
            });

            // -- Header --
            estimate.setValue({ fieldId: 'entity', value: requestBody.customerId });

            setIfPresent(estimate, 'entitystatus',      requestBody.entityStatus);
            setIfPresent(estimate, 'memo',              requestBody.memo);
            setIfPresent(estimate, 'tranid',            requestBody.tranId);
            setIfPresent(estimate, 'otherrefnum',       requestBody.otherRefNum);
            // External IDs are shared across all transaction types, so prefix the estimate's
            // to stop it blocking the sales order later created with the same otherRefNum.
            setIfPresent(estimate, 'externalid',        requestBody.otherRefNum ? 'EST-' + requestBody.otherRefNum : null);
            // Terms always come from the customer record. Any terms sent in the request are ignored.
            var customerTerms = getCustomerTerms(requestBody.customerId);
            if (!isBlankValue(requestBody.terms) && String(requestBody.terms) !== String(customerTerms)) {
                log.audit({ title: 'Request terms ignored', details: 'Request sent terms ' + requestBody.terms + '; using customer terms ' + customerTerms });
            }
            setIfPresent(estimate, 'terms',             customerTerms);
            log.audit({ title: 'Terms set from customer', details: 'Customer ' + requestBody.customerId + ' terms: ' + customerTerms });
            setIfPresent(estimate, 'salesrep',          requestBody.salesRep);
            setIfPresent(estimate, 'department',        requestBody.department);
            setIfPresent(estimate, 'class',             requestBody.classId);
            setIfPresent(estimate, 'location',          requestBody.location);
            setIfPresent(estimate, 'subsidiary',        requestBody.subsidiary);
            setIfPresent(estimate, 'currency',          requestBody.currency);
            setIfPresent(estimate, 'shipmethod',        requestBody.shipMethod);
            setIfPresent(estimate, 'probability',       requestBody.probability);

            // Dates
            setDateIfPresent(estimate, 'trandate',           requestBody.tranDate);
            setDateIfPresent(estimate, 'expectedclosedate',  requestBody.expectedCloseDate);
            setDateIfPresent(estimate, 'duedate',            requestBody.dueDate);
            setDateIfPresent(estimate, 'shipdate',           requestBody.shipDate);

            // Ship-to address (customer address-book line)
            setIfPresent(estimate, 'shipaddresslist', requestBody.shipTo);

            // Inline ship address overrides (only if provided)
            applyInlineShipAddress(estimate, requestBody);

            // Custom fields (TruFoods specific)
            Object.keys(CUSTOM_FIELDS).forEach(function (k) {
                if (requestBody[k] !== undefined && requestBody[k] !== null && requestBody[k] !== '') {
                    try {
                        estimate.setValue({ fieldId: CUSTOM_FIELDS[k], value: requestBody[k] });
                    } catch (e) {
                        log.error({
                            title: 'create_estimate: custom field set failed',
                            details: 'field=' + CUSTOM_FIELDS[k] + ' err=' + e
                        });
                    }
                }
            });

            // -- Line items --
            requestBody.items.forEach(function (line, idx) {
                estimate.selectNewLine({ sublistId: 'item' });

                estimate.setCurrentSublistValue({
                    sublistId: 'item',
                    fieldId:   'item',
                    value:     line.itemId
                });
                estimate.setCurrentSublistValue({
                    sublistId: 'item',
                    fieldId:   'quantity',
                    value:     line.quantity
                });

                setSublistIfPresent(estimate, 'item', 'rate',        line.rate);
                setSublistIfPresent(estimate, 'item', 'amount',      line.amount);
                setSublistIfPresent(estimate, 'item', 'description', line.description);
                setSublistIfPresent(estimate, 'item', 'location',    line.location);

                // NOTE: taxcode is intentionally NOT set from the API payload.
                // Selecting the item (above, in dynamic mode) lets NetSuite source
                // the tax from the item's own tax schedule, which is the value we want.

                estimate.commitLine({ sublistId: 'item' });
            });

            // ----- Save -------------------------------------------------------------
            var estimateId = estimate.save({
                enableSourcing:        true,
                ignoreMandatoryFields: false
            });

            // Re-load lightly to return the tranId
            var saved = record.load({ type: record.Type.ESTIMATE, id: estimateId, isDynamic: false });
            var tranId = saved.getValue({ fieldId: 'tranid' });

            log.audit({ title: 'create_estimate: success', details: 'id=' + estimateId + ' tranId=' + tranId });

            return {
                success:    true,
                estimateId: estimateId,
                tranId:     tranId,
                message:    'Estimate created successfully'
            };

        } catch (ex) {
            log.error({
                title:   'create_estimate: exception',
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

    function isBlankValue(value) {
        return value === undefined || value === null || value === '';
    }

    function setIfPresent(rec, fieldId, value) {
        if (value === undefined || value === null || value === '') return;
        rec.setValue({ fieldId: fieldId, value: value });
    }

    function setDateIfPresent(rec, fieldId, value) {
        if (value === undefined || value === null || value === '') return;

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
        if (value === undefined || value === null || value === '') return;
        rec.setCurrentSublistValue({ sublistId: sublistId, fieldId: fieldId, value: value });
    }

    function applyInlineShipAddress(rec, body) {
        var hasAny = ['shipAddressee','shipAttention','shipAddr1','shipAddr2','shipCity',
                      'shipState','shipZip','shipCountry','shipPhone']
                     .some(function (k) { return body[k] !== undefined && body[k] !== null && body[k] !== ''; });

        if (!hasAny) return;

        var subrec = rec.getSubrecord({ fieldId: 'shippingaddress' });
        if (!subrec) return;

        if (body.shipAddressee) subrec.setValue({ fieldId: 'addressee',  value: body.shipAddressee });
        if (body.shipAttention) subrec.setValue({ fieldId: 'attention',  value: body.shipAttention });
        if (body.shipAddr1)     subrec.setValue({ fieldId: 'addr1',      value: body.shipAddr1 });
        if (body.shipAddr2)     subrec.setValue({ fieldId: 'addr2',      value: body.shipAddr2 });
        if (body.shipCity)      subrec.setValue({ fieldId: 'city',       value: body.shipCity });
        if (body.shipState)     subrec.setValue({ fieldId: 'state',      value: body.shipState });
        if (body.shipZip)       subrec.setValue({ fieldId: 'zip',        value: body.shipZip });
        if (body.shipCountry)   subrec.setValue({ fieldId: 'country',    value: body.shipCountry });
        if (body.shipPhone)     subrec.setValue({ fieldId: 'addrphone',  value: body.shipPhone });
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
