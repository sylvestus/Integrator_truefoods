<?php

namespace App\Http\Controllers\Sanifu;

use App\Http\Controllers\Controller;
use App\Http\Controllers\NetsuiteConnectorController;
use App\Models\CompanyMaster;
use Illuminate\Http\Request;

class SanifuPurchaseOrdersController extends Controller
{
    public $netsuite_connector;

    public function __construct()
    {
        $netsuite_connector = new NetsuiteConnectorController();
        $this->netsuite_connector = $netsuite_connector;
    }

    /**
     * Create a purchase order (LPO) in NetSuite using vw_rl_create_purchase_order RESTlet
     *
     * @OA\Post(
     *     path="/api/truefoods-sanifu/create/purchase-order",
     *     tags={"Purchase Orders"},
     *     summary="Create Purchase Order (LPO)",
     *     description="Create a new purchase order (LPO) for a vendor. At least one line is required in items (stock / raw materials) or expenses (services charged to an expense account).",
     *     @OA\Parameter(name="company_id", in="query", required=true, @OA\Schema(type="integer"), example=6, description="(mandatory) Company identifier"),
     *     @OA\Parameter(name="environment", in="query", required=true, @OA\Schema(type="string", enum={"sandbox","production"}), example="sandbox", description="(mandatory) Environment type"),
     *     @OA\RequestBody(
     *         required=true,
     *         @OA\JsonContent(
     *             required={"company_id","environment","vendorId","tranDate"},
     *             @OA\Property(property="company_id", type="integer", example=6, description="(mandatory) Company identifier"),
     *             @OA\Property(property="environment", type="string", enum={"sandbox","production"}, example="sandbox", description="(mandatory) Environment type"),
     *             @OA\Property(property="vendorId", type="integer", example=2045, description="(mandatory) Vendor internal ID (see get/vendors)"),
     *             @OA\Property(property="tranDate", type="string", format="date", example="2026-11-02", description="(mandatory) Transaction date (YYYY-MM-DD)"),
     *             @OA\Property(property="externalId", type="string", example="LPO-000123", description="Sanifu LPO number. NetSuite rejects a second purchase order with the same externalId, which prevents duplicates on retries"),
     *             @OA\Property(property="tranId", type="string", description="Document number (only when NetSuite auto-numbering is off)"),
     *             @OA\Property(property="dueDate", type="string", format="date", example="2026-11-16", description="Expected receipt date (YYYY-MM-DD)"),
     *             @OA\Property(property="memo", type="string", example="Monthly flour order", description="Purchase order memo/notes"),
     *             @OA\Property(property="subsidiary", type="integer", example=1, description="Subsidiary ID"),
     *             @OA\Property(property="location", type="integer", example=5, description="Receiving location ID (see get/locations)"),
     *             @OA\Property(property="department", type="integer", example=2, description="Division ID (see get/divisions)"),
     *             @OA\Property(property="division", type="integer", example=1, description="Division ID: the NetSuite cost center / class (see get/cost-centers)"),
     *             @OA\Property(property="currency", type="integer", description="Currency ID (defaults to the vendor's currency)"),
     *             @OA\Property(property="terms", type="integer", description="Payment terms ID (defaults to the vendor's terms)"),
     *             @OA\Property(property="employee", type="integer", description="Requestor / buyer employee ID"),
     *             @OA\Property(property="approvalStatus", type="integer", enum={1,2}, description="1 = Pending Approval, 2 = Approved. Leave out to use the account's approval workflow"),
     *             @OA\Property(property="items", type="array", description="Item lines (stock / raw materials, see get/raw-materials)", @OA\Items(
     *                 required={"itemId","quantity"},
     *                 @OA\Property(property="itemId", type="integer", example=812, description="(mandatory) Item ID"),
     *                 @OA\Property(property="quantity", type="number", example=20, description="(mandatory) Quantity"),
     *                 @OA\Property(property="rate", type="number", example=3500, description="Unit cost (defaults to the item's purchase price)"),
     *                 @OA\Property(property="amount", type="number", example=70000, description="Line total amount"),
     *                 @OA\Property(property="units", type="integer", description="Unit of measure ID (defaults to the item's purchase unit)"),
     *                 @OA\Property(property="description", type="string", example="Wheat flour 50kg", description="Line description"),
     *                 @OA\Property(property="taxCode", type="integer", example=7, description="Tax code ID"),
     *                 @OA\Property(property="location", type="integer", example=5, description="Line receiving location ID"),
     *                 @OA\Property(property="department", type="integer", description="Line division ID"),
     *                 @OA\Property(property="division", type="integer", description="Line division ID (NetSuite cost center / class)"),
     *                 @OA\Property(property="expectedReceiptDate", type="string", format="date", description="Line expected receipt date (YYYY-MM-DD)")
     *             )),
     *             @OA\Property(property="expenses", type="array", description="Expense lines (services charged to an expense account, see get/accounts)", @OA\Items(
     *                 required={"accountId","amount"},
     *                 @OA\Property(property="accountId", type="integer", example=612, description="(mandatory) Expense account ID"),
     *                 @OA\Property(property="amount", type="number", example=15000, description="(mandatory) Line amount"),
     *                 @OA\Property(property="memo", type="string", example="Transport", description="Line memo"),
     *                 @OA\Property(property="taxCode", type="integer", example=7, description="Tax code ID"),
     *                 @OA\Property(property="location", type="integer", description="Line location ID"),
     *                 @OA\Property(property="department", type="integer", description="Line division ID"),
     *                 @OA\Property(property="division", type="integer", description="Line division ID (NetSuite cost center / class)")
     *             ))
     *         )
     *     ),
     *     security={{"bearerAuth":{}}},
     *     @OA\Response(response=200, description="Purchase order created successfully"),
     *     @OA\Response(response=400, description="Bad request"),
     *     @OA\Response(response=500, description="Internal server error")
     * )
     *
     * @param Request $request
     * @return \Illuminate\Http\JsonResponse|array
     */
    public function createPurchaseOrder(Request $request)
    {
        try {
            $company_id = $request->company_id;
            $environment = $request->environment;

            $company_data = CompanyMaster::where('id', $company_id)->first();

            if (!$company_data) {
                return response()->json([
                    'status' => 'error',
                    'error_code' => '',
                    'error_message' => 'Company not found'
                ]);
            }

            foreach (['vendorId', 'tranDate'] as $field) {
                if (!$request->filled($field)) {
                    return response()->json([
                        'status' => 'error',
                        'error_code' => 'MISSING_REQUIRED_PARAMETER',
                        'error_message' => $field . ' is required'
                    ]);
                }
            }

            foreach (['items', 'expenses'] as $list) {
                if ($request->has($list) && !is_array($request->input($list))) {
                    return response()->json([
                        'status' => 'error',
                        'error_code' => 'INVALID_LINES',
                        'error_message' => $list . ' must be an array'
                    ]);
                }
            }

            if (count($request->input('items', [])) === 0 && count($request->input('expenses', [])) === 0) {
                return response()->json([
                    'status' => 'error',
                    'error_code' => 'MISSING_REQUIRED_PARAMETER',
                    'error_message' => 'at least one line is required in items or expenses'
                ]);
            }

            if ($environment == 'sandbox') {
                $account_number = $company_data->account_number . '-sb1';
            } else {
                $account_number = $company_data->account_number;
            }

            $url = "https://" . $account_number . ".restlets.api.netsuite.com/app/site/hosting/restlet.nl"
                . "?script=customscript_vw_rl_create_purchase_order"
                . "&deploy=customdeploy_vw_rl_create_purchase_order";

            // Pass through only the fields the RESTlet understands (only() skips absent keys)
            $requestBody = $request->only([
                'vendorId', 'tranDate', 'externalId', 'tranId', 'dueDate', 'memo',
                'subsidiary', 'location', 'department', 'classId', 'currency', 'terms',
                'employee', 'approvalStatus', 'items', 'expenses'
            ]);

            // The API calls the cost center (class) "division"; the RESTlet expects it as classId.
            // classId is still accepted for callers that already send it.
            if ($request->filled('division')) {
                $requestBody['classId'] = $request->division;
            }
            foreach (['items', 'expenses'] as $list) {
                if (!empty($requestBody[$list]) && is_array($requestBody[$list])) {
                    $requestBody[$list] = array_map(function ($line) {
                        if (is_array($line) && array_key_exists('division', $line)) {
                            if ($line['division'] !== null && $line['division'] !== '') {
                                $line['classId'] = $line['division'];
                            }
                            unset($line['division']);
                        }
                        return $line;
                    }, $requestBody[$list]);
                }
            }

            $method = "POST";
            $data = json_encode($requestBody);

            $send_request = $this->netsuite_connector->callRestApi($url, $method, $data, $company_data, $environment);

            if ($send_request['statusCode'] != 200) {
                return response()->json([
                    'status' => 'error',
                    'error_code' => '',
                    'error_message' => $send_request['message']
                ]);
            }

            $responseData = $send_request['message'];

            if (isset($responseData->success) && $responseData->success === false) {
                return response()->json([
                    'status' => 'error',
                    'error_code' => $responseData->error->type ?? '',
                    'error_message' => $responseData->error->message ?? 'An error occurred',
                    'error_details' => $responseData->error->details ?? null
                ]);
            }

            return response()->json([
                'statusCode' => 200,
                'response' => 'Success',
                'data' => $responseData
            ]);

        } catch (\Exception $ex) {
            return response()->json([
                'status' => 'error',
                'error_code' => '',
                'error_message' => 'Error: ' . $ex->getMessage() . ' File: ' . $ex->getFile() . ' Line: ' . $ex->getLine()
            ]);
        }
    }
}
