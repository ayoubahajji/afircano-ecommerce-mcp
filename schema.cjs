'use strict';
const path=require('node:path'),os=require('node:os');
const req=require;
const {z}=req('zod');
const str=z.string().trim().min(1).max(2000);
const amount=z.number().finite().nonnegative();
const count=z.number().int().positive().max(1000000);
const positive=z.number().finite().positive();
const dimensions=z.object({length:positive,width:positive,height:positive}).strict();
const weightFields={packedGramsPerPiece:positive.optional(),netGramsPerPiece:positive.optional(),packagedDimensionsCm:dimensions.optional(),grossWeightConfirmed:z.boolean().optional(),dimensionsConfirmed:z.boolean().optional(),volumetricDivisor:positive.optional()};
const evidence=z.object({attestedBy:str,checkedOn:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),note:str,sourceUrl:z.string().url().optional()}).strict();
const c=z.object({
 name:str,sourceNote:str.optional(),sku:str.optional(),jobToBeDone:str.optional(),supplierUrl:z.string().url().optional(),
 unitCostUsd:amount.optional(),...weightFields,piecesPerOffer:count.optional(),moq:count.optional(),testPieces:count.optional(),
 universalDailyPain:z.boolean().optional(),urgentPain:z.boolean().optional(),demandEvidence:evidence.optional(),
 restrictions:z.object({battery:z.boolean().optional(),solar:z.boolean().optional(),liquid:z.boolean().optional(),cosmetic:z.boolean().optional(),cream:z.boolean().optional(),powder:z.boolean().optional(),supplement:z.boolean().optional()}).strict().optional(),
 exactSupplierSku:z.boolean().optional(),completeInBox:z.boolean().optional(),boxContents:str.optional(),supplierEvidence:evidence.optional(),testQuantityApproval:evidence.optional(),
 instantDaylightDemo:z.boolean().optional(),hook:str.optional(),demoEvidence:evidence.optional(),singleUniversalSku:z.boolean().optional(),
 ads:z.array(z.object({url:z.string().url(),landingPageUrl:z.string().url(),launchDate:z.string(),active:z.boolean().optional(),video:z.boolean().optional(),exactProduct:z.boolean().optional(),evidence:evidence.optional()}).strict()).max(20).default([]),
 notCommonLocally:z.boolean().optional(),localMarketEvidence:evidence.optional(),localMarketsChecked:z.array(z.enum(['TD','BF','ML','CI'])).max(4).optional(),
 upsellIdea:str.optional(),upsellPriceDelta:amount.optional(),upsellExtraPieces:count.optional(),sameCourierFee:z.boolean().optional()
}).strict();
const priceFields={...weightFields,unitCostUsd:amount,packedGramsPerPiece:positive,piecesPerOffer:count.default(1),testPieces:count.default(20),cpdUsd:amount.optional(),targetContributionUsd:amount.optional(),countries:z.array(z.enum(['TD','BF','ML','CI'])).min(1).max(4).optional(),chosenPrices:z.object({TD:amount.optional(),BF:amount.optional(),ML:amount.optional(),CI:amount.optional()}).strict().optional()};
module.exports={req,z,str,c,priceFields,weightFields};
