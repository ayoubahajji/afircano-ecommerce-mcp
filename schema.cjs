'use strict';
const path=require('node:path');
const req=require;
const {policy}=require('./core.cjs');
const countries=Object.keys(policy.countries);
const {z}=req('zod');
const str=z.string().trim().min(1).max(2000);
const amount=z.number().finite().nonnegative();
const count=z.number().int().positive().max(1000000);
const evidence=z.object({attestedBy:str,checkedOn:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),note:str,sourceUrl:z.string().url().optional()}).strict();
const c=z.object({
 name:str,sourceNote:str.optional(),sku:str.optional(),jobToBeDone:str.optional(),supplierUrl:z.string().url().optional(),
 unitCostUsd:amount.optional(),packedGramsPerPiece:amount.optional(),piecesPerOffer:count.optional(),moq:count.optional(),testPieces:count.optional(),
 universalDailyPain:z.boolean().optional(),urgentPain:z.boolean().optional(),demandEvidence:evidence.optional(),
 restrictions:z.object({battery:z.boolean().optional(),solar:z.boolean().optional(),liquid:z.boolean().optional(),cream:z.boolean().optional(),powder:z.boolean().optional(),supplement:z.boolean().optional()}).strict().optional(),
 exactSupplierSku:z.boolean().optional(),grossWeightConfirmed:z.boolean().optional(),completeInBox:z.boolean().optional(),boxContents:str.optional(),supplierEvidence:evidence.optional(),testQuantityApproval:evidence.optional(),
 instantDaylightDemo:z.boolean().optional(),hook:str.optional(),demoEvidence:evidence.optional(),singleUniversalSku:z.boolean().optional(),
 ads:z.array(z.object({url:z.string().url(),landingPageUrl:z.string().url(),launchDate:z.string(),active:z.boolean().optional(),video:z.boolean().optional(),exactProduct:z.boolean().optional(),evidence:evidence.optional()}).strict()).max(20).default([]),
 notCommonLocally:z.boolean().optional(),localMarketEvidence:evidence.optional(),localMarketsChecked:z.array(z.enum(countries)).max(countries.length).optional(),
 upsellIdea:str.optional(),upsellPriceDelta:amount.optional(),upsellExtraPieces:count.optional(),sameCourierFee:z.boolean().optional()
}).strict();
const priceFields={unitCostUsd:amount,packedGramsPerPiece:amount,piecesPerOffer:count.default(1),testPieces:count.default(20),cpdUsd:amount.optional(),targetContributionUsd:amount.optional(),countries:z.array(z.enum(countries)).min(1).max(countries.length).optional(),chosenPrices:z.record(z.string(),amount).optional()};
module.exports={req,z,str,c,priceFields};
