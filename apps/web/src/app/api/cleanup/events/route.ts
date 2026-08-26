import { ApiError, jsonError } from '@/lib/api/rest';

const retired = () => jsonError(new ApiError(410, 'ENDPOINT_RETIRED', 'El bus legacy de eventos Firestore fue retirado'));

export async function POST() { return retired(); }
export async function GET() { return retired(); }
