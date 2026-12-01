<?php

namespace App\Http\Controllers\Sanifu;

use App\Http\Controllers\Controller;
use Illuminate\Http\Request;

class SanifuDepartmentsController extends Controller
{
    /**
     * Get departments. In Truefoods, departments are the NetSuite cost centers (classes),
     * so this reuses the vw_rl_get_cost_centers RESTlet through SanifuCostCentersController.
     *
     * @OA\Get(
     *     path="/api/truefoods-sanifu/get/departments",
     *     tags={"Departments"},
     *     summary="Get Departments",
     *     description="Retrieve a paginated list of departments (NetSuite cost centers / classes) with optional filters. Send departmentId as the classId value on sales orders, estimates and purchase orders",
     *     @OA\Parameter(name="company_id", in="query", required=true, @OA\Schema(type="integer"), example=6, description="(mandatory) Company identifier"),
     *     @OA\Parameter(name="environment", in="query", required=true, @OA\Schema(type="string", enum={"sandbox","production"}), example="sandbox", description="(mandatory) Environment type"),
     *     @OA\Parameter(name="page", in="query", required=false, @OA\Schema(type="integer", default=1), example=1, description="Page number for pagination"),
     *     @OA\Parameter(name="pageSize", in="query", required=false, @OA\Schema(type="integer", default=50), example=50, description="Number of records per page (max 1000)"),
     *     @OA\Parameter(name="departmentId", in="query", required=false, @OA\Schema(type="integer"), description="Filter by specific department internal ID"),
     *     @OA\Parameter(name="name", in="query", required=false, @OA\Schema(type="string"), description="Filter by department name or full name (contains)"),
     *     @OA\Parameter(name="subsidiary", in="query", required=false, @OA\Schema(type="integer"), description="Filter by subsidiary internal ID (departments available to that subsidiary)"),
     *     @OA\Parameter(name="parent", in="query", required=false, @OA\Schema(type="integer"), description="Filter by parent department internal ID"),
     *     @OA\Parameter(name="isInactive", in="query", required=false, @OA\Schema(type="boolean", default=false), description="true returns only inactive departments, false (default) only active ones"),
     *     @OA\Parameter(name="includeInactive", in="query", required=false, @OA\Schema(type="boolean", default=false), description="Return both active and inactive departments (overrides isInactive)"),
     *     security={{"bearerAuth":{}}},
     *     @OA\Response(response=200, description="Successful response"),
     *     @OA\Response(response=400, description="Bad request"),
     *     @OA\Response(response=500, description="Internal server error")
     * )
     *
     * @param Request $request
     * @return \Illuminate\Http\JsonResponse
     */
    public function getDepartments(Request $request)
    {
        try {
            // departmentId is the cost center internal ID
            if ($request->filled('departmentId')) {
                $request->merge(['costCenterId' => $request->departmentId]);
            }

            $response = (new SanifuCostCentersController())->getCostCenters($request);
            $payload = $response->getData(true);

            // Rename the cost center fields to department fields
            if (($payload['statusCode'] ?? null) === 200 && is_array($payload['data'] ?? null)) {
                $payload['data'] = array_map(function ($row) {
                    if (!is_array($row)) {
                        return $row;
                    }
                    $department = [
                        'departmentId' => $row['costCenterId'] ?? null,
                        'name' => $row['name'] ?? null,
                        'fullName' => $row['fullName'] ?? null,
                        'parent' => $row['parent'] ?? null,
                        'parentName' => $row['parentName'] ?? null,
                    ];
                    unset($row['costCenterId'], $row['name'], $row['fullName'], $row['parent'], $row['parentName']);
                    return $department + $row;
                }, $payload['data']);
            }

            return response()->json($payload);

        } catch (\Exception $ex) {
            return response()->json([
                'status' => 'error',
                'error_code' => '',
                'error_message' => 'Error: ' . $ex->getMessage() . ' File: ' . $ex->getFile() . ' Line: ' . $ex->getLine()
            ]);
        }
    }
}
